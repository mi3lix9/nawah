import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { NawahClient, type NawahClientShape } from "./NawahClient.ts"
import { layerReal } from "./real.ts"
import { readToken, writeToken } from "./session.ts"

const storage = new Map<string, string>()
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  },
})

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
        res.writeHead(404).end()
      })
      server.on("upgrade", (_req, socket) => socket.destroy())
      server.listen(0, "127.0.0.1", () =>
        resume(Effect.succeed({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })),
      )
    }),
    ({ server }) => Effect.callback<void>((resume) => void server.close(() => resume(Effect.void))),
  )

const withClient = <A, E>(ticketStatus: number, f: (client: NawahClientShape) => Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    const { url } = yield* stubServer(ticketStatus)
    return yield* NawahClient.pipe(Effect.flatMap(f), Effect.provide(layerReal(url)))
  })

describe("layerReal", () => {
  it.live("a 401 on ws-ticket ends live, clears the session and fails calls with Unauthenticated", () =>
    Effect.scoped(
      withClient(401, (client) =>
        Effect.gen(function* () {
          writeToken("stale")
          const signals = yield* client.live.pipe(Stream.runCollect, Effect.timeout("5 seconds"))
          assert.deepStrictEqual(
            signals.map((s) => s._tag),
            ["Ended"],
          )
          assert.isNull(readToken())
          const err = yield* client.call("me.get", {}).pipe(Effect.flip, Effect.timeout("5 seconds"))
          assert.strictEqual(err._tag, "Unauthenticated")
        }),
      ),
    ),
  )

  it.live("doesn't say Connected while the socket can't open", () =>
    Effect.scoped(
      withClient(200, (client) =>
        Effect.gen(function* () {
          writeToken("good")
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
})
