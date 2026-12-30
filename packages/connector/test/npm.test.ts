import { execFile, execFileSync, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, delimiter, dirname, join } from "node:path"
import { promisify } from "node:util"
import { describe, expect, it } from "@effect/vitest"
import { CONNECTOR_PACKAGE, connectCommand, type ConnectorCommand } from "@nawah/contracts"
import { Effect, Exit, Scope } from "effect"
import pkg from "../package.json" with { type: "json" }
import { FakeNawahState, FakeT3State, freePort, launch, nawahServer, PROJECT, T3_TOKEN, t3Server } from "./fakes.ts"

/**
 * The npm package, as somebody without this repo gets it: packed, run by npx (Node) and by Bun with an empty home
 * folder, and connected to the fake servers. npm is used on purpose here and nowhere else: it is what publishes it.
 */
const run = promisify(execFile)
const root = join(import.meta.dirname, "..")
/**
 * The folder of the real Node, "" without one. Asked of Node itself: a version manager's `node` is a stand-in that needs
 * the real home folder. `bun --bun`, which runs these tests, puts itself on PATH as `node`; that one doesn't count.
 */
const nodeFolder = () => {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!existsSync(join(dir, "node"))) continue
    const print = "process.versions.bun ? '' : process.execPath"
    const path = execFileSync(join(dir, "node"), ["-p", print], { encoding: "utf8" }).trim()
    if (path !== "") return dirname(path)
  }
  return ""
}
const bin = nodeFolder()
const [npm, npx] = [join(bin, "npm"), join(bin, "npx")]

const FAKE_T3 = `#!/bin/sh
echo "$*" >> "$HOME/t3-calls"
case "$*" in
  "auth session issue"*) echo '{"token":"${T3_TOKEN}","sessionId":"sess-1"}' ;;
  "auth session revoke"*) ;;
  *) echo "Unknown subcommand" >&2; exit 1 ;;
esac
`

/** A registry that has this one package, so npx runs the very command a server gives out. */
const registry = async (tarball: string, integrity: string) => {
  const manifest = await Bun.file(join(root, "dist", "npm", "package.json")).json()
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: ({ url }) => {
      const { origin, pathname } = new URL(url)
      if (pathname === "/package.tgz") return new Response(Bun.file(tarball))
      if (pathname !== `/${CONNECTOR_PACKAGE}`) return new Response("{}", { status: 404 })
      const version = { ...manifest, dist: { tarball: `${origin}/package.tgz`, integrity } }
      return Response.json({
        name: manifest.name,
        "dist-tags": { latest: manifest.version },
        versions: { [manifest.version]: version },
      })
    },
  })
  return { url: `http://127.0.0.1:${server.port}/`, stop: () => server.stop(true) }
}

/** A computer with nothing on it but the runtimes, a T3 server and a `t3` command. */
const computer = async (t3Port: number, registryUrl: string) => {
  const home = await mkdtemp(join(tmpdir(), "nawah-npm-"))
  await mkdir(join(home, "bin"))
  await writeFile(join(home, "bin", "t3"), FAKE_T3)
  await chmod(join(home, "bin", "t3"), 0o755)
  await mkdir(join(home, ".t3", "userdata"), { recursive: true })
  await writeFile(
    join(home, ".t3", "userdata", "server-runtime.json"),
    JSON.stringify({ origin: `http://127.0.0.1:${t3Port}` }),
  )
  const env = {
    HOME: home,
    PATH: [join(home, "bin"), bin, dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter),
    npm_config_registry: registryUrl,
    npm_config_update_notifier: "false",
  }
  return { home, env }
}

const until = (what: string, check: () => boolean) =>
  Effect.gen(function* () {
    while (!check()) yield* Effect.sleep("20 millis")
  }).pipe(Effect.timeoutOrElse({ duration: "20 seconds", orElse: () => Effect.die(`timed out waiting for ${what}`) }))

const pack = async () => {
  const dir = await mkdtemp(join(tmpdir(), "nawah-npm-"))
  await run(process.execPath, ["scripts/npm.ts"], { cwd: root })
  const { stdout } = await run(npm, ["pack", join(root, "dist", "npm"), "--json"], { cwd: dir })
  // npm 11 answers a list, npm 12 an object by package name.
  const [packed] = Object.values(JSON.parse(stdout) as object) as [
    { filename: string; integrity: string; files: Array<{ path: string }> },
  ]
  return {
    dir,
    tarball: join(dir, packed.filename),
    integrity: packed.integrity,
    files: packed.files.map((file) => file.path).sort(),
  }
}

describe.skipIf(!existsSync(npm) || !existsSync(npx) || process.platform === "win32")("the npm package", () => {
  it("has one program, its licences and its page, and nothing of this workspace", async () => {
    const { dir, tarball, files } = await pack()
    expect(files).toEqual(["LICENSE", "README.md", "THIRD_PARTY_LICENSES", "nawah-connector.mjs", "package.json"])
    await run("tar", ["-xzf", tarball, "-C", dir])
    const manifest = await readFile(join(dir, "package", "package.json"), "utf8")
    expect(JSON.parse(manifest)).toMatchObject({ name: "nawah-connector", version: pkg.version, license: "MIT" })
    expect(manifest).not.toMatch(/workspace:|catalog:|ependencies|"scripts"|"private"/)
    const code = await readFile(join(dir, "package", "nawah-connector.mjs"), "utf8")
    expect(code).not.toContain(dirname(dirname(root)))
    // A package left out of the file would only be missed on somebody else's computer.
    const imports = [...code.matchAll(/^import .*? from "([^"]+)";$/gm)].map((match) => match[1]!)
    expect(imports.length).toBeGreaterThan(0)
    expect(imports.filter((name) => !name.startsWith("node:") && !["fs", "path", "os"].includes(name))).toEqual([])
    await rm(dir, { recursive: true })
  }, 60_000)

  for (const runtime of ["npx", "bun"] as const)
    it.live(
      `connects a computer with ${runtime}, serves T3 and Nawah, and leaves nothing in T3 when it is removed`,
      () =>
        Effect.scoped(
          Effect.gen(function* () {
            const [t3, nawah] = [new FakeT3State(), new FakeNawahState()]
            const [t3Port, nawahPort] = [freePort(), freePort()]
            for (const layer of [t3Server(t3, t3Port), nawahServer(nawah, nawahPort)]) {
              const scope = yield* launch(layer)
              yield* Effect.addFinalizer(() => Scope.close(scope, Exit.void))
            }
            const url = `http://127.0.0.1:${nawahPort}`
            const { dir, tarball, integrity } = yield* Effect.promise(pack)
            const npmjs = yield* Effect.promise(() => registry(tarball, integrity))
            yield* Effect.addFinalizer(() => Effect.promise(() => npmjs.stop()))
            const { home, env } = yield* Effect.promise(() => computer(t3Port, npmjs.url))
            yield* Effect.addFinalizer(() =>
              Effect.promise(() => Promise.all([dir, home].map((path) => rm(path, { recursive: true, force: true })))),
            )
            const given = connectCommand(url, "GOOD-CODE", true).split(" ")
            expect(given[0]).toBe("npx")
            let command = [npx, ...given.slice(1, given.indexOf("connect"))]
            if (runtime === "bun") {
              yield* Effect.promise(() => run(npm, ["install", "--prefix", home, tarball], { env, cwd: home }))
              command = [process.execPath, join(home, "node_modules", "nawah-connector", "nawah-connector.mjs")]
            }
            const cli = (...args: Array<string>) => {
              const child = spawn(command[0]!, [...command.slice(1), ...args], { env, cwd: home })
              const seen = { out: "", code: undefined as number | null | undefined }
              for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => void (seen.out += data))
              child.on("close", (code) => void (seen.code = code))
              return Object.assign(seen, { child })
            }
            const ended = (seen: ReturnType<typeof cli>) =>
              until("the connector to end", () => seen.code !== undefined).pipe(
                Effect.tapDefect(() => Effect.sync(() => console.log(seen.out))),
              )

            const help = cli("--help")
            yield* ended(help)
            expect(help).toMatchObject({ code: 0, out: expect.stringContaining("install-service") })

            const wrong = cli("connect", url, "BAD-CODE")
            yield* ended(wrong)
            expect(wrong).toMatchObject({
              code: 1,
              out: expect.stringContaining("The link code is wrong, used or expired."),
            })
            expect(yield* Effect.promise(() => readFile(join(home, "t3-calls"), "utf8"))).toContain(
              "auth session revoke sess-1",
            )
            const config = join(home, ".config", "nawah")
            expect(existsSync(config)).toBe(false)

            const linked = cli("connect", url, "GOOD-CODE")
            yield* Effect.addFinalizer(() => Effect.sync(() => void linked.child.kill()))
            yield* until("hello", () => nawah.hellos.length > 0).pipe(
              Effect.tapDefect(() => Effect.sync(() => console.log(linked.out))),
            )
            expect(nawah.hellos[0]).toMatchObject({ connectorVersion: pkg.version, t3Version: t3.version })
            nawah.send({ _tag: "ListProjects", commandId: "c1" } as unknown as ConnectorCommand)
            yield* until("the projects", () => nawah.results.length > 0)
            expect(nawah.results[0]).toMatchObject({ ok: true, projects: [{ id: PROJECT.id }] })

            // What T3 starts for each agent: from npx's folder, which may go, it has to be the copy.
            const [entry] = Object.values(t3.mcpServers) as Array<{ transport: { command: string; args: string[] } }>
            const { command: program, args } = entry!.transport
            expect(basename(program)).toBe(runtime === "npx" ? "node" : "bun")
            expect(args).toEqual([runtime === "npx" ? join(config, "nawah-connector.mjs") : command[1]!, "mcp"])
            const bridge = run(program, args, { env, cwd: home })
            bridge.child.stdin!.end('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n')
            const { stdout } = yield* Effect.promise(() => bridge)
            expect(JSON.parse(stdout)).toMatchObject({ id: 1, result: { serverInfo: { name: "nawah" } } })

            nawah.revoke()
            yield* ended(linked)
            expect(linked).toMatchObject({ code: 78, out: expect.stringContaining("removed in Nawah") })
            expect(t3.mcpServers).toEqual({})
            expect(yield* Effect.promise(() => readdir(config))).toEqual(
              runtime === "npx" ? ["nawah-connector.mjs"] : [],
            )
          }),
        ),
      60_000,
    )
})
