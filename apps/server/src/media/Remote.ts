import { Context, Data, Effect, Layer } from "effect"
import { lookup } from "node:dns/promises"
import type { IncomingMessage } from "node:http"
import https from "node:https"

const response = (res: IncomingMessage, chunks: ReadonlyArray<Buffer>): RemoteResponse => ({
  status: res.statusCode ?? 0,
  location: res.headers.location ?? null,
  contentType: res.headers["content-type"] ?? null,
  body: new Uint8Array(Buffer.concat(chunks)),
  rateLimitReset: Number(res.headers["x-ratelimit-reset"]) || null,
})

export class RemoteError extends Data.TaggedError("RemoteError")<{ readonly reason: string }> {}

export interface RemoteResponse {
  readonly status: number
  readonly location: string | null
  readonly contentType: string | null
  readonly body: Uint8Array
  /** When a used-up rate limit starts over (`x-ratelimit-reset`, epoch seconds), when the server says. */
  readonly rateLimitReset?: number | null
}

/**
 * The network side of the remote-image proxy, link previews and Bot templates, a service so tests can stand in for the internet. `resolve` answers every
 * address of a host; `get` makes one HTTPS request that connects to `ip` (the address already checked) and no other,
 * reads at most `maxBytes` of the body (more is an error) and never follows a redirect.
 */
export class Remote extends Context.Service<
  Remote,
  {
    resolve(host: string): Effect.Effect<ReadonlyArray<string>, RemoteError>
    get(request: {
      url: URL
      ip: string
      maxBytes: number
      accept?: string
      headers?: Readonly<Record<string, string>>
      /** Past `maxBytes`, answer the first `maxBytes` instead of failing (a page's head is at its start). */
      truncate?: boolean
    }): Effect.Effect<RemoteResponse, RemoteError>
  }
>()("@nawah/server/media/Remote") {
  static readonly layer = Layer.succeed(
    Remote,
    Remote.of({
      resolve: (host) =>
        Effect.tryPromise({
          try: async () => (await lookup(host, { all: true })).map((a) => a.address),
          catch: () => new RemoteError({ reason: "the host does not resolve" }),
        }),
      get: ({ url, ip, maxBytes, accept = "image/*", headers = {}, truncate = false }) =>
        Effect.callback<RemoteResponse, RemoteError>((resume, signal) => {
          // `lookup` hands the socket the checked address, so a second DNS answer can't redirect it; TLS still checks the host name.
          const req = https.get(
            url,
            {
              headers: { accept, "user-agent": "nawah-link-preview (like WhatsApp, facebookexternalhit)", ...headers },
              lookup: (_host: string, _options: unknown, cb: (...args: Array<unknown>) => void) =>
                cb(null, [{ address: ip, family: ip.includes(":") ? 6 : 4 }]),
              signal,
            } as never,
            (res) => {
              const chunks: Array<Buffer> = []
              let size = 0
              res.on("data", (chunk: Buffer) => {
                size += chunk.length
                if (size > maxBytes) {
                  req.destroy()
                  if (!truncate) return resume(Effect.fail(new RemoteError({ reason: "the file is too big" })))
                  chunks.push(chunk.subarray(0, chunk.length - (size - maxBytes)))
                  resume(Effect.succeed(response(res, chunks)))
                } else chunks.push(chunk)
              })
              res.on("end", () => resume(Effect.succeed(response(res, chunks))))
              res.on("error", () => resume(Effect.fail(new RemoteError({ reason: "the connection broke" }))))
            },
          )
          req.on("error", () => resume(Effect.fail(new RemoteError({ reason: "could not connect" }))))
        }),
    }),
  )
}
