import { Context, Data, Effect, Layer } from "effect"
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

/**
 * The network side of push, a service so tests stand in for the push services. One HTTPS POST that connects to `ip`
 * (the address `postPublic` checked) and no other, and never follows a redirect.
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
  }
>()("@nawah/server/push/PushHttp") {
  static readonly layer = Layer.succeed(
    PushHttp,
    PushHttp.of({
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
  )
}
