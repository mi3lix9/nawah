// The summaries stream of the real client, against a stand-in server that speaks the RPC's JSON over a WebSocket.
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import type { AddressInfo, Socket } from "node:net"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber, Stream } from "effect"
import { NawahClient, type NawahClientShape, type TokenStore } from "./NawahClient.ts"
import { layerReal } from "./real.ts"

const tokens: TokenStore = { get: Effect.succeed("t"), set: () => Effect.void }

/** The text frames (masked, client-sent) of one chunk. */
const texts = (d: Buffer) => {
  const out: Array<string> = []
  for (let i = 0; i + 1 < d.length;) {
    const op = d[i]! & 0x0f
    const len7 = d[i + 1]! & 0x7f
    const [len, head] = len7 === 126 ? [d.readUInt16BE(i + 2), 4] : [len7, 2]
    const mask = d.subarray(i + head, i + head + 4)
    const body = Buffer.from(d.subarray(i + head + 4, i + head + 4 + len))
    body.forEach((b, j) => (body[j] = b ^ mask[j % 4]!))
    if (op === 1) out.push(body.toString("utf8"))
    i += head + 4 + len
  }
  return out
}
const frame = (value: unknown) => {
  const body = Buffer.from(JSON.stringify(value))
  const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, 0, 0])
  if (body.length >= 126) head.writeUInt16BE(body.length, 2)
  return Buffer.concat([head, body])
}

type Asked = { readonly _tag: string; readonly id: string; readonly tag: string }
const chunk = (r: Asked, value: unknown) => ({ _tag: "Chunk", requestId: r.id, values: [value] })
const die = (r: Asked, defect: string) => ({
  _tag: "Exit",
  requestId: r.id,
  exit: { _tag: "Failure", cause: [{ _tag: "Die", defect }] },
})
const done = (r: Asked) => ({ _tag: "Exit", requestId: r.id, exit: { _tag: "Success" } })
const read = (seq: number) => ({ _tag: "Read", marker: { conversationId: "c_1", memberId: "p_1", seq } })
const changed = { _tag: "Changed", what: "daily-story" }

/** `refuse`: how many dials fail first; `ticket`: the status of `ws-ticket`. `info`: what `GET /api/info` answers. `reply`: what a request gets back; `n` counts requests of its tag. */
const standIn = (info: unknown, reply: (r: Asked, n: number) => ReadonlyArray<unknown>, refuse = 0, ticket = 200) =>
  Effect.acquireRelease(
    Effect.callback<{ url: string; asked: Array<string>; sockets: Set<Socket>; close: () => void }>((resume) => {
      const asked: Array<string> = []
      const sockets = new Set<Socket>()
      const server = createServer((req, res) => {
        res.writeHead(req.url === "/api/info" ? 200 : ticket, { "content-type": "application/json" })
        res.end(JSON.stringify(req.url === "/api/info" ? info : { ticket: "t1" }))
      })
      let dials = 0
      server.on("upgrade", (req, socket: Socket) => {
        if (dials++ < refuse) return void socket.destroy()
        sockets.add(socket)
        const accept = createHash("sha1")
          .update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
          .digest("base64")
        socket.write(
          `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
        )
        socket.on("error", () => {})
        socket.on("data", (d: Buffer) => {
          for (const text of texts(d))
            for (const m of [JSON.parse(text)].flat() as Array<Asked>) {
              if (m._tag === "Ping") socket.write(frame({ _tag: "Pong" }))
              if (m._tag !== "Request") continue
              asked.push(m.tag)
              for (const answer of reply(m, asked.filter((t) => t === m.tag).length)) socket.write(frame(answer))
            }
        })
      })
      server.listen(0, "127.0.0.1", () =>
        resume(
          Effect.succeed({
            url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
            asked,
            sockets,
            close: () => {
              server.close()
              sockets.forEach((s) => s.destroy())
              server.closeAllConnections()
            },
          }),
        ),
      )
    }),
    ({ close }) => Effect.sync(close),
  )

const rules = (summaries: string) => ({ app: "nawah", name: null, rules: { summaries } })
const clientOf = (url: string) => NawahClient.pipe(Effect.provide(layerReal(url, tokens)))

/** Runs both streams for `ms`; what each said, by tag. */
const listen = (client: NawahClientShape, ms: number, during: Effect.Effect<void> = Effect.void) =>
  Effect.gen(function* () {
    const live: Array<string> = []
    const summaries: Array<string> = []
    const a = yield* Effect.forkChild(client.live.pipe(Stream.runForEach((s) => Effect.sync(() => live.push(s._tag)))))
    const b = yield* Effect.forkChild(
      client.summaries.pipe(Stream.runForEach((s) => Effect.sync(() => summaries.push(s._tag)))),
    )
    yield* during
    yield* Effect.sleep(ms)
    const ended = b.pollUnsafe() !== undefined
    yield* Fiber.interrupt(a)
    yield* Fiber.interrupt(b)
    return { live, summaries, ended }
  })

describe("layerReal: summaries", () => {
  it.live("a server with them: the stream says Subscribed, then its events, beside the main one", () =>
    Effect.gen(function* () {
      const s = yield* standIn(rules("on"), (r) => [chunk(r, r.tag === "summaries.subscribe" ? changed : read(1))])
      const client = yield* clientOf(s.url)
      yield* client.info
      const got = yield* listen(client, 400)
      assert.deepStrictEqual(got.live, ["Connected", "Event"])
      assert.deepStrictEqual(got.summaries, ["Subscribed", "Event"])
      assert.strictEqual(s.sockets.size, 1)
    }).pipe(Effect.scoped),
  )

  for (const [name, info] of [
    ["turned off", rules("off")],
    ["rules but no summaries (an older server)", { app: "nawah", name: null, rules: { mode: "open" } }],
    ["no rules at all (a still older one)", { app: "nawah", name: null }],
  ] as const)
    it.live(`${name}: nothing of the group is ever sent`, () =>
      Effect.gen(function* () {
        const s = yield* standIn(info, (r) => (r.tag === "events.subscribe" ? [chunk(r, read(1))] : [done(r)]))
        const client = yield* clientOf(s.url)
        assert.strictEqual((yield* client.info).rules.summaries, "off")
        const got = yield* listen(client, 300)
        assert.deepStrictEqual(got, { live: ["Connected", "Event"], summaries: [], ended: true })
        assert.strictEqual((yield* Effect.flip(client.call("summaries.nowLines", {})))._tag, "ServerOutdated")
        assert.deepStrictEqual(
          s.asked.filter((tag) => tag !== "stickers.changes" && tag !== "reports.changes"),
          ["events.subscribe"],
        )
      }).pipe(Effect.scoped),
    )

  it.live("until the server said so, nothing is sent either", () =>
    Effect.gen(function* () {
      const s = yield* standIn(rules("on"), () => [])
      const client = yield* clientOf(s.url)
      assert.deepStrictEqual(yield* Stream.runCollect(client.summaries), [])
      assert.deepStrictEqual(s.asked, [])
    }).pipe(Effect.scoped),
  )

  for (const [name, bad] of [
    ["a defect", (r: Asked) => [die(r, `Unknown request tag: ${r.tag}`)]],
    ["an event this app can't read", (r: Asked) => [chunk(r, { _tag: "FromTheFuture" })]],
    ["an end", (r: Asked) => [done(r)]],
  ] as const)
    it.live(`${name} on it is retried alone: the main stream and its socket don't notice`, () =>
      Effect.gen(function* () {
        const s = yield* standIn(rules("on"), (r, n) =>
          r.tag !== "summaries.subscribe" ? [chunk(r, read(1))] : n === 1 ? bad(r) : [chunk(r, changed)],
        )
        const client = yield* clientOf(s.url)
        yield* client.info
        const got = yield* listen(client, 2200)
        assert.deepStrictEqual(got.live, ["Connected", "Event"])
        assert.deepStrictEqual(got.summaries, ["Subscribed", "Subscribed", "Event"])
        assert.strictEqual(s.sockets.size, 1)
        assert.strictEqual(s.asked.filter((t) => t === "events.subscribe").length, 1)
      }).pipe(Effect.scoped),
    )

  it.live("dials that fail at first: both start once one gets through", () =>
    Effect.gen(function* () {
      const s = yield* standIn(rules("on"), (r) => [chunk(r, r.tag === "summaries.subscribe" ? changed : read(1))], 1)
      const client = yield* clientOf(s.url)
      yield* client.info
      const got = yield* listen(client, 4000)
      assert.deepStrictEqual(got.live.slice(-2), ["Connected", "Event"])
      assert.deepStrictEqual(got.summaries.slice(-2), ["Subscribed", "Event"])
    }).pipe(Effect.scoped),
  )

  it.live("a refused session ends it too: it doesn't dial again", () =>
    Effect.gen(function* () {
      const s = yield* standIn(rules("on"), () => [], 0, 401)
      const client = yield* clientOf(s.url)
      yield* client.info
      const got = yield* listen(client, 1800)
      assert.deepStrictEqual(got, { live: ["Ended"], summaries: [], ended: true })
      assert.strictEqual(s.sockets.size, 0)
    }).pipe(Effect.scoped),
  )

  it.live("the socket goes: both come back", () =>
    Effect.gen(function* () {
      const s = yield* standIn(rules("on"), (r) => [chunk(r, r.tag === "summaries.subscribe" ? changed : read(1))])
      const client = yield* clientOf(s.url)
      yield* client.info
      const cut = Effect.sleep(300).pipe(Effect.andThen(Effect.sync(() => s.sockets.forEach((x) => x.destroy()))))
      const got = yield* listen(client, 4000, cut)
      assert.deepStrictEqual(got.live.slice(-2), ["Connected", "Event"])
      assert.include(got.live, "Disconnected")
      assert.deepStrictEqual(got.summaries.slice(-2), ["Subscribed", "Event"])
      assert.isAbove(got.summaries.filter((t) => t === "Subscribed").length, 1)
    }).pipe(Effect.scoped),
  )
})
