import { Context, Data, Effect, Layer } from "effect"

export class OutsideHttpError extends Data.TaggedError("OutsideHttpError")<{
  /** In words, safe to show and log: never the URL (a Telegram URL carries the bot token) or a header. */
  readonly reason: string
  readonly status: number | null
}> {}

export interface OutsideRequest {
  readonly method: "GET" | "POST"
  readonly url: string
  readonly headers?: Readonly<Record<string, string>>
  /** Sent as JSON. */
  readonly json?: unknown
  /** Default 30 s; a Telegram long poll asks for more. */
  readonly timeoutMs?: number
}

/**
 * The network side of Connections (Resend, Telegram's Bot API), a service so tests stand in for the internet. Answers
 * the parsed JSON body of a 2xx response; anything else is an `OutsideHttpError`.
 */
export class OutsideHttp extends Context.Service<
  OutsideHttp,
  { request(req: OutsideRequest): Effect.Effect<unknown, OutsideHttpError> }
>()("@nawah/server/connections/OutsideHttp") {
  static readonly layer = Layer.succeed(
    OutsideHttp,
    OutsideHttp.of({
      request: (req) =>
        Effect.tryPromise({
          try: async (signal) => {
            const res = await fetch(req.url, {
              method: req.method,
              headers: { ...(req.json !== undefined ? { "content-type": "application/json" } : {}), ...req.headers },
              ...(req.json !== undefined ? { body: JSON.stringify(req.json) } : {}),
              signal: AbortSignal.any([signal, AbortSignal.timeout(req.timeoutMs ?? 30_000)]),
            })
            const text = await res.text()
            if (!res.ok)
              throw new OutsideHttpError({ reason: `the service answered ${res.status}`, status: res.status })
            try {
              return JSON.parse(text) as unknown
            } catch {
              throw new OutsideHttpError({
                reason: "the service answered something that isn't JSON",
                status: res.status,
              })
            }
          },
          catch: (e) =>
            e instanceof OutsideHttpError
              ? e
              : new OutsideHttpError({ reason: "the service can't be reached", status: null }),
        }),
    }),
  )

  /** Nothing reaches the network: every request fails as offline. The test app's default. */
  static readonly layerOffline = Layer.succeed(
    OutsideHttp,
    OutsideHttp.of({
      request: () => Effect.fail(new OutsideHttpError({ reason: "offline", status: null })),
    }),
  )
}
