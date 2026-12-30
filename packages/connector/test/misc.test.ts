import { mkdtemp, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "@effect/vitest"
import { Console, Duration, Effect, Exit, Fiber, Option, Scope } from "effect"
import { backoff } from "../src/backoff.ts"
import { forgetLink, saveLinked } from "../src/cli.ts"
import { ConfigError, deleteConfig, loadConfig, saveConfig } from "../src/config.ts"
import { DiscoverError, findT3 } from "../src/discover.ts"
import { keepLinked, tagsThreads } from "../src/nawah.ts"
import { launchdPlist, systemdUnit } from "../src/service.ts"
import { T3Client } from "../src/t3/T3Client.ts"
import { CONNECTOR_TOKEN, FakeT3State, freePort, launch, T3_TOKEN, t3Server } from "./fakes.ts"

const tmp = () => Effect.promise(() => mkdtemp(join(tmpdir(), "nawah-connector-")))

describe("tagsThreads", () => {
  it("says T3 0.1.18 and later tag threads, and gives an unknown version the benefit", () => {
    expect(["0.1.16", "0.1.17", "0.0.99"].map(tagsThreads)).toEqual([false, false, false])
    expect(["0.1.18", "0.1.20-beta", "0.2.0", "1.0.0", "unknown"].map(tagsThreads)).toEqual([
      true,
      true,
      true,
      true,
      true,
    ])
  })
})

describe("backoff", () => {
  it("doubles from 1 s and stops at 30 s", () => {
    const secs = [0, 1, 2, 3, 4, 5, 6, 10].map((n) => Duration.toMillis(backoff(n, () => 0)) / 1000)
    expect(secs).toEqual([1, 2, 4, 8, 16, 30, 30, 30])
  })
  it("takes up to half off for jitter, never more", () => {
    expect(Duration.toMillis(backoff(2, () => 0.999))).toBeGreaterThanOrEqual(2000)
    expect(Duration.toMillis(backoff(2, () => 0.999))).toBeLessThanOrEqual(2100)
    for (let i = 0; i < 50; i++) {
      const ms = Duration.toMillis(backoff(3))
      expect(ms).toBeGreaterThanOrEqual(4000)
      expect(ms).toBeLessThanOrEqual(8000)
    }
  })
})

describe("config file", () => {
  const cfg = { nawahUrl: "http://n", connectorToken: "c", t3Url: "http://t", t3Token: "t" }
  it.effect("round-trips, and a missing file is not an error", () =>
    Effect.gen(function* () {
      const path = join(yield* tmp(), "nested", "connector.json")
      expect(Option.isNone(yield* loadConfig(path))).toBe(true)
      yield* saveConfig(cfg, path)
      expect(yield* loadConfig(path)).toEqual(Option.some(cfg))
      yield* deleteConfig(path)
      yield* deleteConfig(path)
      expect(Option.isNone(yield* loadConfig(path))).toBe(true)
    }),
  )
  it.effect("names the file when it is not a valid config", () =>
    Effect.gen(function* () {
      const path = join(yield* tmp(), "connector.json")
      yield* Effect.promise(() => writeFile(path, JSON.stringify({ nawahUrl: 1 })))
      const error = yield* Effect.flip(loadConfig(path))
      expect(error).toBeInstanceOf(ConfigError)
      expect(error.message).toContain(path)
    }),
  )
})

describe("a corrupt config file", () => {
  const corrupt = Effect.gen(function* () {
    const path = join(yield* tmp(), "connector.json")
    yield* Effect.promise(() => writeFile(path, '{"nawahUrl": "http://n", '))
    return path
  })
  it.effect("is a one-line ConfigError naming the file, not a SyntaxError defect", () =>
    Effect.gen(function* () {
      const path = yield* corrupt
      const error = yield* Effect.flip(loadConfig(path))
      expect(error).toBeInstanceOf(ConfigError)
      expect(error.message).toContain(path)
      expect(error.message).not.toContain("\n")
    }),
  )
  it.effect("`forget` deletes it anyway", () =>
    Effect.gen(function* () {
      const path = yield* corrupt
      yield* Effect.acquireUseRelease(
        Effect.sync(() => void (process.env.NAWAH_CONNECTOR_CONFIG = path)),
        () => forgetLink(() => Effect.die("no session id to revoke")),
        () => Effect.sync(() => void delete process.env.NAWAH_CONNECTOR_CONFIG),
      )
      const exists = yield* Effect.promise(() =>
        stat(path).then(
          () => true,
          () => false,
        ),
      )
      expect(exists).toBe(false)
    }),
  )
})

describe("forget", () => {
  it.live("takes Nawah's MCP server out of T3 before it revokes the session, and leaves the others", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const state = new FakeT3State()
        Object.assign(state.mcpServers, { nawah_0a1b2c3d4e5f: {}, mine: {} })
        const port = freePort()
        const scope = yield* launch(t3Server(state, port))
        yield* Effect.addFinalizer(() => Scope.close(scope, Exit.void))
        const path = join(yield* tmp(), "connector.json")
        const link = { nawahUrl: "http://n", connectorToken: "c", t3Url: `http://127.0.0.1:${port}`, t3Token: T3_TOKEN }
        yield* saveConfig({ ...link, t3SessionId: "s", mcpServer: "nawah_0a1b2c3d4e5f" }, path)
        let atRevoke: Array<string> = []
        yield* Effect.acquireUseRelease(
          Effect.sync(() => void (process.env.NAWAH_CONNECTOR_CONFIG = path)),
          () => forgetLink(() => Effect.sync(() => void (atRevoke = Object.keys(state.mcpServers)))),
          () => Effect.sync(() => void delete process.env.NAWAH_CONNECTOR_CONFIG),
        )
        expect(atRevoke).toEqual(["mine"])
        expect(Option.isNone(yield* loadConfig(path))).toBe(true)
      }),
    ),
  )
})

describe("saving a new link", () => {
  const base = { nawahUrl: "http://n", connectorToken: "c", t3Url: "http://t", t3Token: "t" }
  const recorder = (fails = false) => {
    const revoked: Array<string> = []
    return {
      revoked,
      revoke: (id: string) =>
        Effect.suspend(() => {
          revoked.push(id)
          return fails ? Effect.fail(new DiscoverError({ message: "t3 is down" })) : Effect.void
        }),
    }
  }

  it.effect("revokes the previous link's T3 session once the new one is saved", () =>
    Effect.gen(function* () {
      const path = join(yield* tmp(), "connector.json")
      yield* saveConfig({ ...base, t3SessionId: "old" }, path)
      const { revoked, revoke } = recorder()
      yield* saveLinked({ ...base, t3SessionId: "new" }, revoke, path)
      expect(revoked).toEqual(["old"])
      expect(yield* loadConfig(path)).toEqual(Option.some({ ...base, t3SessionId: "new" }))
    }),
  )
  it.effect("revokes the new T3 session when the save fails, and keeps the previous link's", () =>
    Effect.gen(function* () {
      const dir = yield* tmp()
      const blocker = join(dir, "file")
      yield* Effect.promise(() => writeFile(blocker, "x"))
      const { revoked, revoke } = recorder()
      const error = yield* Effect.flip(
        saveLinked({ ...base, t3SessionId: "new" }, revoke, join(blocker, "connector.json")),
      )
      expect(error).toBeInstanceOf(ConfigError)
      expect(revoked).toEqual(["new"])
    }),
  )
  it.effect("revokes nothing without an old session, and a failing revoke does not fail the save", () =>
    Effect.gen(function* () {
      const path = join(yield* tmp(), "connector.json")
      const first = recorder()
      yield* saveLinked({ ...base, t3SessionId: "a" }, first.revoke, path)
      expect(first.revoked).toEqual([])
      const second = recorder(true)
      const lines: Array<unknown> = []
      yield* saveLinked({ ...base, t3SessionId: "b" }, second.revoke, path).pipe(
        Effect.provideService(Console.Console, {
          ...globalThis.console,
          log: (...args: Array<unknown>) => void lines.push(args[0]),
        }),
      )
      expect(second.revoked).toEqual(["a"])
      expect(lines).toEqual([
        "Could not revoke T3 session a (t3 is down); remove it in T3 → Settings → Sharing & access.",
      ])
      expect((yield* loadConfig(path)).pipe(Option.map((c) => c.t3SessionId))).toEqual(Option.some("b"))
    }),
  )
  it.effect("ignores a corrupt previous config", () =>
    Effect.gen(function* () {
      const path = join(yield* tmp(), "connector.json")
      yield* Effect.promise(() => writeFile(path, "{nope"))
      const { revoked, revoke } = recorder()
      yield* saveLinked({ ...base, t3SessionId: "new" }, revoke, path)
      expect(revoked).toEqual([])
    }),
  )
})

describe("finding T3", () => {
  const withEnv = <A, E, R>(url: string, body: Effect.Effect<A, E, R>) =>
    Effect.acquireUseRelease(
      Effect.sync(() => void (process.env.T3_URL = url)),
      () => body,
      () => Effect.sync(() => void delete process.env.T3_URL),
    )
  const serve = (state: FakeT3State) =>
    Effect.gen(function* () {
      const port = freePort()
      const scope = yield* launch(t3Server(state, port))
      yield* Effect.addFinalizer(() => Scope.close(scope, Exit.void))
      return `http://127.0.0.1:${port}`
    })

  it.live("uses T3_URL and reads the version", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* serve(new FakeT3State())
        expect(yield* withEnv(`${url}/`, findT3)).toEqual({ url, version: "0.1.16", known: true })
      }),
    ),
  )
  it.live("accepts a newer T3 with the same protocol but marks it untested", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const state = new FakeT3State()
        state.version = "0.2.0"
        const url = yield* serve(state)
        expect(yield* withEnv(url, findT3)).toMatchObject({ version: "0.2.0", known: false })
      }),
    ),
  )
  it.live("refuses a T3 that speaks another orchestration protocol", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const state = new FakeT3State()
        state.protocol = 3
        const url = yield* serve(state)
        const error = yield* Effect.flip(withEnv(url, findT3))
        expect(error).toBeInstanceOf(DiscoverError)
        expect(error.message).toContain("protocol 3")
      }),
    ),
  )
  it.live("tells the user to start T3 when nothing answers", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(withEnv(`http://127.0.0.1:${freePort()}`, findT3))
      expect(error.message).toContain("Start T3 Code or run `t3 serve`")
    }),
  )
})

describe("service files", () => {
  const spec = { runtime: "/usr/bin/bun", script: "/opt/nawah/bin.ts", path: "/usr/bin:/bin" }
  it("systemd unit starts the connector, restarts it on failure, and not after exit 78 (revoked)", () => {
    const unit = systemdUnit(spec)
    expect(unit).toContain("ExecStart=/usr/bin/bun /opt/nawah/bin.ts start")
    expect(unit).toContain("Restart=on-failure")
    expect(unit).toContain("RestartPreventExitStatus=78")
    expect(unit).not.toContain("Restart=always")
    expect(unit).toContain("WantedBy=default.target")
  })
  const odd = { runtime: "/Users/a b/bin/bun", script: "/opt/x & y/bin.ts", path: "/home/a b/bin:/opt/100%/bin" }
  it("systemd unit quotes a PATH and arguments with spaces and escapes %", () => {
    const unit = systemdUnit(odd)
    expect(unit).toContain('Environment="PATH=/home/a b/bin:/opt/100%%/bin"')
    expect(unit).toContain('ExecStart="/Users/a b/bin/bun" "/opt/x & y/bin.ts" start')
  })
  it("launchd plist escapes XML in every string", () => {
    const plist = launchdPlist(odd)
    expect(plist).toContain("<string>/opt/x &amp; y/bin.ts</string>")
    expect(plist).not.toContain("x & y")
  })
  it("launchd plist runs at load and restarts only after a failed exit", () => {
    const plist = launchdPlist(spec)
    expect(plist).toContain("<string>app.nawah.connector</string>")
    expect(plist).toContain("<string>/opt/nawah/bin.ts</string><string>start</string>")
    expect(plist).toContain("<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>")
  })
})

describe("exit code when there is no link", () => {
  it.live("`start` without a config exits 78, so the service manager does not respawn it", () =>
    Effect.gen(function* () {
      const dir = yield* tmp()
      const proc = Bun.spawn([process.execPath, join(import.meta.dirname, "../src/bin.ts"), "start"], {
        env: { ...process.env, NAWAH_CONNECTOR_CONFIG: join(dir, "missing.json") },
        stdout: "pipe",
        stderr: "pipe",
      })
      const [code, err] = yield* Effect.promise(() => Promise.all([proc.exited, new Response(proc.stderr).text()]))
      expect(err).toContain("Not linked yet")
      expect(code).toBe(78)
    }),
  )
})

describe("exit code for a corrupt config", () => {
  it.live("`start` with an unreadable connector.json exits 78, so the service manager does not respawn it", () =>
    Effect.gen(function* () {
      const file = join(yield* tmp(), "connector.json")
      yield* Effect.promise(() => writeFile(file, "{nope"))
      const proc = Bun.spawn([process.execPath, join(import.meta.dirname, "../src/bin.ts"), "start"], {
        env: { ...process.env, NAWAH_CONNECTOR_CONFIG: file },
        stdout: "pipe",
        stderr: "pipe",
      })
      const [code, err] = yield* Effect.promise(() => Promise.all([proc.exited, new Response(proc.stderr).text()]))
      expect(err).toContain("is not valid JSON")
      expect(code).toBe(78)
    }),
  )
})

describe("Nawah socket", () => {
  it.live("sends the connector token as a Bearer header on the upgrade", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const seen: Array<string | null> = []
        const server = Bun.serve({
          port: 0,
          fetch: (req, srv) => {
            seen.push(req.headers.get("authorization"))
            return srv.upgrade(req) ? undefined : new Response("no", { status: 400 })
          },
          websocket: { message() {} },
        })
        yield* Effect.addFinalizer(() => Effect.sync(() => void server.stop(true)))
        const fiber = yield* keepLinked({
          nawahUrl: `http://127.0.0.1:${server.port}`,
          connectorToken: CONNECTOR_TOKEN,
          machineName: "m",
          t3Version: "v",
          connectorVersion: "c",
        }).pipe(Effect.provide(T3Client.layer({ url: "http://127.0.0.1:1", token: "x" })), Effect.forkChild)
        while (seen.length === 0) yield* Effect.sleep("20 millis")
        yield* Fiber.interrupt(fiber)
        expect(seen[0]).toBe(`Bearer ${CONNECTOR_TOKEN}`)
      }),
    ),
  )
})

describe("machineName", () => {
  it("fits the server's rule: no control chars, 1-100 chars", async () => {
    const { machineName } = await import("../src/discover.ts")
    expect(machineName("a\u0000b")).toBe("ab")
    expect(machineName("x".repeat(150))).toHaveLength(100)
    expect(machineName("  \u0007 ")).toBe("computer")
  })
})
