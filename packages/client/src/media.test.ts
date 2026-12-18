import { createServer, type IncomingMessage, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { assert, describe, it } from "@effect/vitest"
import type { MediaId } from "@nawah/contracts"
import { Deferred, Effect, Fiber } from "effect"
import { ticketCache, uploadMedia } from "./media.ts"
import { NawahClient } from "./NawahClient.ts"
import { layerFake } from "./fake/backend.ts"

describe("ticketCache", () => {
  it.effect("reuses a ticket until a minute before it expires, then renews it", () =>
    Effect.gen(function* () {
      let clock = 0
      let fetched = 0
      const cache = ticketCache(
        Effect.sync(() => ({ ticket: `t${++fetched}`, expiresAt: 3_600_000 as never })),
        () => clock,
      )
      assert.strictEqual(yield* cache.get, "t1")
      clock = 3_500_000
      assert.strictEqual(yield* cache.get, "t1")
      clock = 3_540_001
      assert.strictEqual(yield* cache.get, "t2")
      cache.clear()
      assert.strictEqual(yield* cache.get, "t3")
    }),
  )

  it.live("concurrent callers share one fetch", () =>
    Effect.gen(function* () {
      let fetched = 0
      const cache = ticketCache(
        Effect.gen(function* () {
          fetched++
          yield* Effect.sleep("20 millis")
          return { ticket: `t${fetched}`, expiresAt: Date.now() + 3_600_000 } as never
        }),
      )
      const all = yield* Effect.all([cache.get, cache.get, cache.get, cache.get], { concurrency: "unbounded" })
      assert.deepStrictEqual(all, ["t1", "t1", "t1", "t1"])
      assert.strictEqual(fetched, 1)
    }),
  )

  it.live("a caller interrupted mid-fetch doesn't fail the others waiting on it", () =>
    Effect.gen(function* () {
      const cache = ticketCache(
        Effect.sleep("40 millis").pipe(Effect.as({ ticket: "t1", expiresAt: Date.now() + 3_600_000 } as never)),
      )
      const first = yield* Effect.forkChild(cache.get)
      yield* Effect.sleep("5 millis")
      const second = yield* Effect.forkChild(cache.get)
      yield* Effect.sleep("5 millis")
      yield* Fiber.interrupt(first)
      assert.strictEqual(yield* Fiber.join(second), "t1")
    }),
  )

  it.live("clear drops a fetch in flight: the old session's ticket is never cached", () =>
    Effect.gen(function* () {
      let fetched = 0
      const gate = yield* Deferred.make<void>()
      const cache = ticketCache(
        Effect.gen(function* () {
          const n = ++fetched
          if (n === 1) yield* Deferred.await(gate)
          return { ticket: `t${n}`, expiresAt: Date.now() + 3_600_000 } as never
        }),
      )
      const old = yield* Effect.forkChild(cache.get)
      yield* Effect.sleep("10 millis")
      cache.clear()
      yield* Deferred.succeed(gate, undefined)
      yield* Fiber.join(old)
      assert.strictEqual(yield* cache.get, "t2")
      assert.strictEqual(fetched, 2)
    }),
  )
})

interface Seen {
  headers: IncomingMessage["headers"]
  body: Buffer
}

/** A stand-in `POST /api/media` answering `status` with `reply`. */
const media = (status: number, reply: unknown) =>
  Effect.acquireRelease(
    Effect.callback<{ server: Server; url: string; seen: Array<Seen> }>((resume) => {
      const seen: Array<Seen> = []
      const server = createServer((req, res) => {
        const chunks: Array<Buffer> = []
        req.on("data", (c: Buffer) => chunks.push(c))
        req.on("end", () => {
          seen.push({ headers: req.headers, body: Buffer.concat(chunks) })
          res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(reply))
        })
      })
      server.listen(0, "127.0.0.1", () =>
        resume(Effect.succeed({ server, seen, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })),
      )
    }),
    ({ server }) =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void))
        server.closeAllConnections()
      }),
  )

const stored = {
  id: "md_00000000-0000-4000-8000-000000000001",
  kind: "image",
  contentType: "image/png",
  name: "é.png",
  size: 3,
  width: null,
  height: null,
  durationMs: null,
  waveform: null,
}

describe("uploadMedia", () => {
  it.live("posts the bytes with the bearer token, the type and the meta (ASCII-escaped) and answers the Media", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { url, seen } = yield* media(201, stored)
        const progress: Array<number> = []
        const out = yield* uploadMedia(
          url,
          "tok",
          new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
          { name: "é.png" },
          (f) => progress.push(f),
        )
        assert.strictEqual(out.id, stored.id)
        const [req] = seen
        assert.deepStrictEqual([...req!.body], [1, 2, 3])
        assert.strictEqual(req!.headers.authorization, "Bearer tok")
        assert.strictEqual(req!.headers["content-type"], "image/png")
        assert.strictEqual(req!.headers["x-nawah-media"], '{"name":"\\u00e9.png"}')
        assert.deepStrictEqual(progress, [1])
      }),
    ),
  )

  it.live("maps 400, 401, 429, an unreadable answer and an unreachable server", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fail = (status: number, reply: unknown) =>
          Effect.scoped(
            media(status, reply).pipe(
              Effect.flatMap(({ url }) => uploadMedia(url, "t", new Blob(["x"]), { name: "x" })),
              Effect.flip,
            ),
          )
        const invalid = yield* fail(400, { message: "Not an image" })
        assert.deepStrictEqual([invalid._tag, "message" in invalid && invalid.message], ["Invalid", "Not an image"])
        assert.strictEqual((yield* fail(401, {}))._tag, "Unauthenticated")
        assert.strictEqual((yield* fail(429, {}))._tag, "RateLimited")
        assert.strictEqual((yield* fail(201, { nope: 1 }))._tag, "Invalid")
        const offline = yield* uploadMedia("http://127.0.0.1:1", "t", new Blob(["x"]), { name: "x" }).pipe(Effect.flip)
        assert.strictEqual(offline._tag, "Offline")
      }),
    ),
  )
})

describe("fake client media", () => {
  it.live("upload keeps the file and mediaUrl serves it; an unknown id is NotFound", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const client = yield* NawahClient
        const progress: Array<number> = []
        const m = yield* client.upload(
          new Blob(["abc"], { type: "audio/mpeg" }),
          { name: "song.mp3", durationMs: 1000 },
          (f) => progress.push(f),
        )
        assert.deepStrictEqual([m.kind, m.size, m.name, m.durationMs, progress], ["audio", 3, "song.mp3", 1000, [1]])
        const url = yield* client.mediaUrl(m.id)
        assert.match(url, /^(blob|data):/)
        const gone = yield* client.mediaUrl("md_00000000-0000-4000-8000-00000000dead" as MediaId).pipe(Effect.flip)
        assert.strictEqual(gone._tag, "NotFound")
        const sent = yield* client.call("messages.send", {
          conversationId: (yield* client.call("home.list", {})).flatMap((r) =>
            r.type === "conversation" ? [r.conversation.id] : [],
          )[0]!,
          body: "",
          content: { _tag: "media", items: [{ _tag: "upload", mediaId: m.id }] },
          clientId: "client-0001",
          threadRootId: null,
          alsoSentToRoom: false,
        })
        assert.strictEqual(sent.content?._tag, "media")
      }).pipe(Effect.provide(layerFake())),
    ),
  )
})
