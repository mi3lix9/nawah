import { Context, Data, Effect, Layer } from "effect"
import http2 from "node:http2"
import https from "node:https"

export class PushHttpError extends Data.TaggedError("PushHttpError")<{
  /** In words, safe to log: never the address, which lets whoever has it reach the device. */
  readonly reason: string
  readonly retry: boolean
}> {}

export interface PushResponse {
  readonly status: number
  /** The `retry-after` header as it came. */
  readonly retryAfter: string | null
  /** The first MAX_BODY bytes. */
  readonly body: string
}

const MAX_BODY = 16_384

/** Apple wants one connection kept open, not one for each notification. A closed one is replaced at the next send. */
const appleSessions = Effect.acquireRelease(
  Effect.sync(() => new Map<string, http2.ClientHttp2Session>()),
  (open) => Effect.sync(() => open.forEach((s) => s.destroy())),
).pipe(
  Effect.map((open) => (origin: string) => {
    const now = open.get(origin)
    if (now && !now.closed && !now.destroyed) return now
    const session = http2.connect(origin)
    const over = () => {
      if (open.get(origin) === session) open.delete(origin)
    }
    // Its requests fail by themselves; unheard, an error here would end the server.
    session.on("error", over)
    session.on("goaway", over)
    session.on("close", over)
    open.set(origin, session)
    return session
  }),
)

/**
 * The network side of push, a service so tests stand in for the push services. One HTTPS POST that connects to `ip`
 * (the address `postPublic` checked) and no other, and never follows a redirect. `postApple` speaks HTTP/2, which is all
 * Apple takes, to an origin the server itself names.
 */
export class PushHttp extends Context.Service<
  PushHttp,
  {
    post(request: {
      readonly url: URL
      readonly ip: string
      readonly headers: Readonly<Record<string, string>>
      readonly body: Uint8Array | string
    }): Effect.Effect<PushResponse, PushHttpError>
    postApple(request: {
      readonly origin: string
      readonly path: string
      readonly headers: Readonly<Record<string, string>>
      readonly body: string
    }): Effect.Effect<PushResponse, PushHttpError>
  }
>()("@nawah/server/push/PushHttp") {
  static readonly layer = Layer.effect(
    PushHttp,
    Effect.map(appleSessions, (connect) =>
      PushHttp.of({
        postApple: ({ origin, path, headers, body }) =>
          Effect.callback<PushResponse, PushHttpError>((resume) => {
            const fail = () => resume(Effect.fail(new PushHttpError({ reason: "could not connect", retry: true })))
            const session = connect(origin)
            const req = session.request({ ":method": "POST", ":path": path, ...headers })
            let status = 0
            let retryAfter: string | null = null
            let text = ""
            req.setEncoding("utf8")
            req.on("response", (h) => {
              status = Number(h[":status"] ?? 0)
              retryAfter = h["retry-after"] ?? null
            })
            req.on("data", (chunk: string) => {
              if (text.length < MAX_BODY) text += chunk
            })
            req.on("end", () => (status === 0 ? fail() : resume(Effect.succeed({ status, retryAfter, body: text }))))
            req.on("error", fail)
            // The session can end without a word to its requests.
            req.on("close", fail)
            req.end(body)
            // Given up. The next one gets a new connection, in case this one is dead; what others still have on it goes on.
            return Effect.sync(() => {
              req.close(http2.constants.NGHTTP2_CANCEL)
              session.close()
            })
          }).pipe(
            Effect.timeoutOrElse({
              duration: "10 seconds",
              orElse: () => Effect.fail(new PushHttpError({ reason: "it took too long", retry: true })),
            }),
          ),
        post: ({ url, ip, headers, body }) =>
          Effect.callback<PushResponse, PushHttpError>((resume, signal) => {
            const fail = () => resume(Effect.fail(new PushHttpError({ reason: "could not connect", retry: true })))
            const req = https.request(
              url,
              {
                method: "POST",
                headers: { ...headers, "content-length": String(Buffer.byteLength(body)) },
                // `lookup` hands the socket the checked address; TLS still checks the host name.
                lookup: (_host: string, _options: unknown, cb: (...args: Array<unknown>) => void) =>
                  cb(null, [{ address: ip, family: ip.includes(":") ? 6 : 4 }]),
                signal,
              } as never,
              (res) => {
                const chunks: Array<Buffer> = []
                let size = 0
                const done = () => {
                  const after = res.headers["retry-after"]
                  resume(
                    Effect.succeed({
                      status: res.statusCode ?? 0,
                      retryAfter: after ?? null,
                      body: Buffer.concat(chunks).toString("utf8"),
                    }),
                  )
                }
                res.on("data", (chunk: Buffer) => {
                  size += chunk.length
                  if (size <= MAX_BODY) return void chunks.push(chunk)
                  done()
                  req.destroy()
                })
                res.on("end", done)
                res.on("error", fail)
              },
            )
            req.on("error", fail)
            req.end(body)
          }),
      }),
    ),
  )
}
