import { describe, expect, it } from "@effect/vitest"
import { Effect, Exit, Scope } from "effect"
import { registerMcpServer } from "../src/cli.ts"
import { bridgeLine, runBridge, type BridgeOptions } from "../src/mcpBridge.ts"
import { T3Client } from "../src/t3/T3Client.ts"
import { FakeT3State, freePort, launch, T3_TOKEN, t3Server } from "./fakes.ts"

const link = { nawahUrl: "http://nawah.test/", connectorToken: "tok" }

/** A fake Nawah `/api/mcp`: records each request, answers with `answer`. */
const fakeNawah = (answer: (body: { id?: unknown; method: string }) => Response | Promise<Response>) => {
  const seen: Array<{ url: string; headers: Record<string, string>; body: unknown }> = []
  const fetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { id?: unknown; method: string }
    seen.push({ url, headers: init.headers as Record<string, string>, body })
    return answer(body)
  }) as unknown as typeof globalThis.fetch
  return { seen, fetch }
}

const ok = (body: { id?: unknown }) => Response.json({ jsonrpc: "2.0", id: body.id, result: { from: "nawah" } })
const line = (method: string, id?: number, params?: object) =>
  JSON.stringify({ jsonrpc: "2.0", ...(id === undefined ? {} : { id }), method, ...(params ? { params } : {}) })

describe("the MCP bridge", () => {
  it.live("forwards each message to Nawah with the token and the agent's T3 thread", () =>
    Effect.promise(async () => {
      const nawah = fakeNawah(ok)
      const out = await bridgeLine(line("tools/list", 1), { link, t3ThreadId: "thr-1", fetch: nawah.fetch })
      expect(JSON.parse(out!)).toEqual({ jsonrpc: "2.0", id: 1, result: { from: "nawah" } })
      expect(nawah.seen[0]).toMatchObject({
        url: "http://nawah.test/api/mcp",
        headers: { authorization: "Bearer tok", "x-nawah-t3-thread": "thr-1" },
        body: { method: "tools/list", id: 1 },
      })
      // No thread: no header, and Nawah answers with no tools.
      await bridgeLine(line("tools/list", 2), { link, t3ThreadId: null, fetch: nawah.fetch })
      expect(nawah.seen[1]!.headers).not.toHaveProperty("x-nawah-t3-thread")
    }),
  )

  it.live("a notification gets no answer", () =>
    Effect.promise(async () => {
      const nawah = fakeNawah(() => new Response(null, { status: 202 }))
      expect(await bridgeLine(line("notifications/initialized"), { link, t3ThreadId: "t", fetch: nawah.fetch })).toBe(
        null,
      )
    }),
  )

  it.live("not linked, refused or unreachable: no tools, and calls fail with the reason", () =>
    Effect.promise(async () => {
      const cases: Array<[BridgeOptions, RegExp]> = [
        [{ link: null, t3ThreadId: "t" }, /not linked/],
        [
          { link, t3ThreadId: "t", fetch: fakeNawah(() => new Response(null, { status: 401 })).fetch },
          /connect` again/,
        ],
        [
          {
            link,
            t3ThreadId: "t",
            fetch: (async () => {
              throw new Error("ECONNREFUSED")
            }) as unknown as typeof fetch,
          },
          /unreachable: ECONNREFUSED/,
        ],
        [{ link, t3ThreadId: "t", fetch: fakeNawah(() => new Response("", { status: 500 })).fetch }, /HTTP 500/],
      ]
      for (const [options, why] of cases) {
        const init = JSON.parse((await bridgeLine(line("initialize", 1, { protocolVersion: "2025-03-26" }), options))!)
        expect(init.result).toMatchObject({ protocolVersion: "2025-03-26", serverInfo: { name: "nawah" } })
        expect(JSON.parse((await bridgeLine(line("tools/list", 2), options))!).result).toEqual({ tools: [] })
        const call = JSON.parse((await bridgeLine(line("tools/call", 3, { name: "x" }), options))!)
        expect(call.error.message).toMatch(why)
      }
    }),
  )

  it.live("bad JSON is a parse error", () =>
    Effect.promise(async () => {
      const out = JSON.parse((await bridgeLine("{nope", { link: null, t3ThreadId: null }))!)
      expect(out.error.code).toBe(-32700)
      for (const odd of ["null", "[]", "3"])
        expect(JSON.parse((await bridgeLine(odd, { link: null, t3ThreadId: null }))!).error.code).toBe(-32600)
    }),
  )

  it.live("answers lines as they finish: a slow call does not hold up a ping", () =>
    Effect.promise(async () => {
      const nawah = fakeNawah(async (body) => {
        if (body.method === "tools/call") await Bun.sleep(50)
        return body.id === undefined ? new Response(null, { status: 202 }) : ok(body)
      })
      const written: Array<number> = []
      async function* input() {
        yield `${line("tools/call", 1, { name: "slow" })}\n${line("ping", 2)}`
        yield `\n${line("notifications/initialized")}\n`
      }
      await runBridge(input(), (l) => void written.push(JSON.parse(l).id), {
        link,
        t3ThreadId: "t",
        fetch: nawah.fetch,
      })
      expect(written).toEqual([2, 1])
      expect(nawah.seen).toHaveLength(3)
    }),
  )
})

describe("registerMcpServer", () => {
  const harness = Effect.fnUntraced(function* () {
    const state = new FakeT3State()
    const port = freePort()
    const scope = yield* launch(t3Server(state, port))
    yield* Effect.addFinalizer(() => Scope.close(scope, Exit.void))
    const layer = T3Client.layer({ url: `http://127.0.0.1:${port}`, token: T3_TOKEN })
    return { state, layer }
  })

  const spec = { runtime: "/usr/bin/bun", script: "/opt/nawah/bin.ts", configPath: "/x/c.json" }
  const entry = (script: string, env: Array<object> = [{ name: "NAWAH_CONNECTOR_CONFIG", value: "/x/c.json" }]) => ({
    enabled: true,
    transport: { type: "stdio", command: "/usr/bin/bun", args: [script, "mcp"], env },
  })

  it.live("adds the connector's own runtime and script, run as `mcp`, under this computer's name for it", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { state, layer } = yield* harness()
        expect(yield* registerMcpServer("nawah_1", spec).pipe(Effect.provide(layer))).toBe("nawah_1")
        expect(state.mcpServers).toEqual({ nawah_1: entry("/opt/nawah/bin.ts") })
      }),
    ),
  )

  it.live("removes what earlier connectors of this link added, and nothing else", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { state, layer } = yield* harness()
        const kept = {
          nawah_other: entry("/opt/nawah/bin.ts", [{ name: "NAWAH_CONNECTOR_CONFIG", value: "/y/c.json" }]),
          linear: { enabled: true, transport: { type: "http", url: "https://example.com" } },
          mine: entry("/home/ann/server.ts"),
        }
        Object.assign(state.mcpServers, kept, {
          nawah: entry("/opt/nawah/bin.ts"),
          nawah_0a1b2c3d4e5f: entry("/old/nawah/packages/connector/src/bin.ts"),
        })
        yield* registerMcpServer("nawah_1", spec).pipe(Effect.provide(layer))
        expect(state.mcpServers).toEqual({ ...kept, nawah_1: entry("/opt/nawah/bin.ts") })
      }),
    ),
  )

  it.live("a person's own server called nawah stays", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { state, layer } = yield* harness()
        const own = { enabled: true, transport: { type: "stdio", command: "node", args: ["server.js"], env: [] } }
        state.mcpServers.nawah = own
        yield* registerMcpServer("nawah_1", { runtime: spec.runtime, script: spec.script }).pipe(Effect.provide(layer))
        expect(state.mcpServers.nawah).toEqual(own)
      }),
    ),
  )

  it.live("a T3 session without providers:manage leaves the connector running, with no server of its own", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { state, layer } = yield* harness()
        state.failSettings = true
        expect(yield* registerMcpServer("nawah_1", spec).pipe(Effect.provide(layer))).toBeNull()
        expect(state.mcpServers).toEqual({})
      }),
    ),
  )
})
