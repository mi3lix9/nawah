import { Context, Data, Effect, Layer } from "effect"
import { lookup } from "node:dns/promises"
import https from "node:https"

export class RemoteError extends Data.TaggedError("RemoteError")<{ readonly reason: string }> {}

export interface RemoteResponse {
  readonly status: number
  readonly location: string | null
  readonly contentType: string | null
  readonly body: Uint8Array
}

/**
 * The network side of the remote-image proxy, a service so tests can stand in for the internet. `resolve` answers every
 * address of a host; `get` makes one HTTPS request that connects to `ip` (the address already checked) and no other,
 * reads at most `maxBytes` of the body (more is an error) and never follows a redirect.
 */
export class Remote extends Context.Service<
  Remote,
  {
    resolve(host: string): Effect.Effect<ReadonlyArray<string>, RemoteError>
    get(request: { url: URL; ip: string; maxBytes: number }): Effect.Effect<RemoteResponse, RemoteError>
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
      get: ({ url, ip, maxBytes }) =>
        Effect.callback<RemoteResponse, RemoteError>((resume, signal) => {
          // `lookup` hands the socket the checked address, so a second DNS answer can't redirect it; TLS still checks the host name.
          const req = https.get(
            url,
            {
              headers: { accept: "image/*", "user-agent": "nawah-image-proxy" },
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
                  resume(Effect.fail(new RemoteError({ reason: "the image is too big" })))
                } else chunks.push(chunk)
              })
              res.on("end", () =>
                resume(
                  Effect.succeed({
                    status: res.statusCode ?? 0,
                    location: res.headers.location ?? null,
                    contentType: res.headers["content-type"] ?? null,
                    body: new Uint8Array(Buffer.concat(chunks)),
                  }),
                ),
              )
              res.on("error", () => resume(Effect.fail(new RemoteError({ reason: "the connection broke" }))))
            },
          )
          req.on("error", () => resume(Effect.fail(new RemoteError({ reason: "could not connect" }))))
        }),
    }),
  )
}
