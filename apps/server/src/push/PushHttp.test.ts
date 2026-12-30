import { it } from "@effect/vitest"
import { Effect, Fiber } from "effect"
import { createServer, type Http2Server, type ServerHttp2Session, type ServerHttp2Stream } from "node:http2"
import type { AddressInfo } from "node:net"
import { expect } from "vitest"
import { PushHttp } from "./PushHttp.ts"

// The real HTTP/2 client against a server of its own: Apple takes nothing else, and it can't be reached from a test.

interface Seen {
  readonly path: string
  readonly topic: string
  readonly body: string
}

const apple = Effect.acquireRelease(
  Effect.promise(
    () =>
      new Promise<{
        readonly server: Http2Server
        readonly origin: string
        readonly seen: Array<Seen>
        readonly sessions: Set<ServerHttp2Session>
      }>((done) => {
        const seen: Array<Seen> = []
        const sessions = new Set<ServerHttp2Session>()
        const server = createServer()
        server.on("session", (s) => sessions.add(s))
        server.on("stream", (stream: ServerHttp2Stream, headers) => {
          let body = ""
          stream.setEncoding("utf8")
          stream.on("data", (d: string) => (body += d))
          stream.on("end", () => {
            const path = String(headers[":path"])
            if (path.endsWith("/silent")) return
            if (path.endsWith("/slow")) setTimeout(() => (stream.respond({ ":status": 200 }), stream.end()), 200)
            seen.push({ path, topic: String(headers["apns-topic"]), body })
            if (path.endsWith("/bad")) {
              stream.respond({ ":status": 400, "retry-after": "7" })
              return stream.end('{"reason":"BadDeviceToken"}')
            }
            if (path.endsWith("/slow")) return
            stream.respond({ ":status": 200 })
            stream.end()
          })
        })
        server.listen(0, "127.0.0.1", () =>
          done({ server, seen, sessions, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }),
        )
      }),
  ),
  ({ server, sessions }) =>
    Effect.sync(() => {
      for (const s of sessions) s.destroy()
      server.close()
    }),
)

const post = (origin: string, token: string) =>
  Effect.flatMap(PushHttp, (http) =>
    http.postApple({ origin, path: `/3/device/${token}`, headers: { "apns-topic": "app.nawah.one" }, body: "{}" }),
  )

it.live("posts to Apple over one HTTP/2 connection, and opens another when it was closed", () =>
  Effect.gen(function* () {
    const { origin, seen, sessions } = yield* apple
    expect(yield* post(origin, "one")).toEqual({ status: 200, retryAfter: null, body: "" })
    expect(yield* post(origin, "bad")).toEqual({
      status: 400,
      retryAfter: "7",
      body: '{"reason":"BadDeviceToken"}',
    })
    expect(seen).toEqual([
      { path: "/3/device/one", topic: "app.nawah.one", body: "{}" },
      { path: "/3/device/bad", topic: "app.nawah.one", body: "{}" },
    ])
    expect(sessions.size).toBe(1)
    for (const s of sessions) s.close()
    yield* Effect.sleep("50 millis")
    expect(yield* post(origin, "two")).toMatchObject({ status: 200 })
    expect(sessions.size).toBe(2)
  }).pipe(Effect.scoped, Effect.provide(PushHttp.layer)),
)

it.live("one that Apple never answers is given up without the others beside it", () =>
  Effect.gen(function* () {
    const { origin, sessions } = yield* apple
    const slow = yield* Effect.forkChild(post(origin, "slow"))
    expect(yield* post(origin, "silent").pipe(Effect.timeoutOption("80 millis"))).toMatchObject({ _tag: "None" })
    expect(yield* post(origin, "next")).toMatchObject({ status: 200 })
    expect(yield* Fiber.join(slow)).toMatchObject({ status: 200 })
    expect(sessions.size).toBe(2)
  }).pipe(Effect.scoped, Effect.provide(PushHttp.layer)),
)

it.live("nobody there: it fails, to be tried again, and the server lives on", () =>
  Effect.gen(function* () {
    expect(yield* Effect.flip(post("http://127.0.0.1:1", "x"))).toMatchObject({ retry: true })
  }).pipe(Effect.provide(PushHttp.layer)),
)
