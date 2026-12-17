import { createHash } from "node:crypto"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { NawahClient, type NawahClientShape, type TokenStore } from "./NawahClient.ts"
import { layerReal } from "./real.ts"

/** An in-memory token store, like one account's slot in secure storage. */
const memoryTokens = (initial: string | null = null): TokenStore & { value: () => string | null } => {
  let token = initial
  return { get: Effect.sync(() => token), set: (t) => Effect.sync(() => void (token = t)), value: () => token }
}

let signIns = 0

/** Opcodes of the (masked, client-sent) WebSocket frames in one chunk. */
const opcodes = (d: Buffer) => {
  const out: Array<number> = []
  for (let i = 0; i + 1 < d.length;) {
    out.push(d[i]! & 0x0f)
    const len7 = d[i + 1]! & 0x7f
    const [len, head] =
      len7 === 126 ? [d.readUInt16BE(i + 2), 4] : len7 === 127 ? [Number(d.readBigUInt64BE(i + 2)), 10] : [len7, 2]
    i += head + 4 + len
  }
  return out
}

/** A stand-in Nawah server: `ws-ticket` answers `ticketStatus`; nothing accepts the socket. */
const stubServer = (ticketStatus: number) =>
  Effect.acquireRelease(
    Effect.callback<{ server: Server; url: string }>((resume) => {
      const server = createServer((req, res) => {
        if (req.url === "/api/auth/ws-ticket") {
          res.writeHead(ticketStatus, { "content-type": "application/json" })
          res.end(ticketStatus === 200 ? JSON.stringify({ ticket: "t1" }) : JSON.stringify({}))
          return
        }
        if (req.url === "/api/auth/sign-in" || req.url === "/api/auth/sign-out") {
          const signIn = req.url === "/api/auth/sign-in"
          res.writeHead(signIn ? 200 : 204, { "content-type": "application/json" })
          res.end(
            signIn
              ? JSON.stringify({
                  token: `tok-${++signIns}`,
                  expiresAt: 0,
                  person: {
                    id: "p_1",
                    handle: "ann",
                    displayName: "Ann",
                    avatarColor: "#000",
                    photoUpdatedAt: null,
                    createdAt: 0,
                  },
                })
              : undefined,
          )
          return
        }
        res.writeHead(404).end()
      })
      server.on("upgrade", (_req, socket) => socket.destroy())
      server.listen(0, "127.0.0.1", () =>
        resume(Effect.succeed({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })),
      )
    }),
    ({ server }) =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void))
        server.closeAllConnections()
      }),
  )

const withClient = <A, E>(
  ticketStatus: number,
  tokens: TokenStore,
  f: (client: NawahClientShape) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const { url } = yield* stubServer(ticketStatus)
    return yield* NawahClient.pipe(Effect.flatMap(f), Effect.provide(layerReal(url, tokens)))
  })

describe("layerReal", () => {
  const tokens = memoryTokens("stale")

  it.live("a 401 on ws-ticket ends live, clears the session and fails calls with Unauthenticated", () =>
    Effect.scoped(
      withClient(401, tokens, (client) =>
        Effect.gen(function* () {
          const signals = yield* client.live.pipe(Stream.runCollect, Effect.timeout("5 seconds"))
          assert.deepStrictEqual(
            signals.map((s) => s._tag),
            ["Ended"],
          )
          assert.isNull(tokens.value())
          const err = yield* client.call("me.get", {}).pipe(Effect.flip, Effect.timeout("5 seconds"))
          assert.strictEqual(err._tag, "Unauthenticated")
        }),
      ),
    ),
  )

  it.live("restore: a refused session is null and clears the token", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const t = memoryTokens("stale")
        const person = yield* withClient(401, t, (c) => c.restore.pipe(Effect.timeout("5 seconds")))
        assert.isNull(person)
        assert.isNull(t.value())
      }),
    ),
  )

  it.live("restore: an unreachable socket keeps the token", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const t = memoryTokens("good")
        yield* withClient(200, t, (c) => c.restore.pipe(Effect.timeoutOption("1500 millis")))
        assert.strictEqual(t.value(), "good")
      }),
    ),
  )

  it.live("closing the layer closes its socket", () =>
    Effect.gen(function* () {
      let closed = false
      const { url, server } = yield* stubServer(200)
      server.removeAllListeners("upgrade")
      // Accept the socket and ignore requests; a close frame (opcode 8) means the client let go.
      server.on("upgrade", (req, socket) => {
        const accept = createHash("sha1")
          .update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
          .digest("base64")
        socket.write(
          `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
        )
        socket.on("data", (d: Buffer) => {
          if (!opcodes(d).includes(0x8)) return
          closed = true
          socket.end(Buffer.from([0x88, 0])) // answer the close handshake
        })
        socket.on("close", () => (closed = true))
      })
      yield* Effect.scoped(
        NawahClient.pipe(
          Effect.flatMap((c) => c.call("me.get", {}).pipe(Effect.timeoutOption("300 millis"))),
          Effect.provide(layerReal(url, memoryTokens("good"))),
        ),
      )
      yield* Effect.sleep("200 millis")
      assert.isTrue(closed)
    }).pipe(Effect.scoped),
  )

  it.live("doesn't say Connected while the socket can't open", () =>
    Effect.scoped(
      withClient(200, memoryTokens("good"), (client) =>
        Effect.gen(function* () {
          const seen: Array<string> = []
          yield* client.live.pipe(
            Stream.runForEach((s) => Effect.sync(() => seen.push(s._tag))),
            Effect.timeoutOption("1500 millis"),
          )
          assert.notInclude(seen, "Connected")
        }),
      ),
    ),
  )

  it.live("two accounts keep separate sessions", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { url } = yield* stubServer(200)
        const a = memoryTokens()
        const b = memoryTokens("b-token")
        const clientOf = (tokens: TokenStore) => NawahClient.pipe(Effect.provide(layerReal(url, tokens)))
        const A = yield* clientOf(a)
        yield* clientOf(b)
        yield* A.signIn({ email: "a@x.io", password: "pw" })
        assert.isNotNull(a.value())
        assert.strictEqual(b.value(), "b-token")
        // Signing out A leaves B's session intact; B signing in or out never touches A.
        yield* A.signOut
        assert.isNull(a.value())
        assert.strictEqual(b.value(), "b-token")
        // A fresh account C starts with no session even though A just signed in.
        yield* A.signIn({ email: "a@x.io", password: "pw" })
        assert.isNull(yield* (yield* clientOf(memoryTokens())).restore)
      }),
    ),
  )
})
