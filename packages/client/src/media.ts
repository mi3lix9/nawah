// Media over HTTP for the real backend: the ticket cache behind `mediaUrl`, and `POST /api/media`.
// Platform-neutral: XMLHttpRequest (browser, React Native) for upload progress, else fetch (Bun, Node).
import { Invalid, Media, type MediaTicket, type MediaUpload, RateLimited, Unauthenticated } from "@nawah/contracts"
import { Deferred, Effect, Schema } from "effect"
import { tClient } from "./messages.ts"
import { type ClientFailure, Offline, type UploadProgress } from "./NawahClient.ts"

/** Renew this long before `expiresAt`, so a URL handed out now still works for a while. */
const RENEW_BEFORE_MS = 60_000

/**
 * One session's media ticket, fetched on demand and renewed before it expires. Callers that ask while a fetch is under
 * way share it. `clear` on sign-in and sign-out also drops that fetch: what it brings back is never cached.
 */
export const ticketCache = (fetchTicket: Effect.Effect<MediaTicket, ClientFailure>, now: () => number = Date.now) => {
  let cached: MediaTicket | null = null
  let flight: Deferred.Deferred<MediaTicket, ClientFailure> | null = null
  let generation = 0
  const fetchShared = Effect.suspend(() => {
    if (flight !== null) return Deferred.await(flight)
    const mine = Deferred.makeUnsafe<MediaTicket, ClientFailure>()
    const started = generation
    flight = mine
    // Detached: the fetch belongs to every waiter, so one caller going away (an unmounted tile) can't fail the rest.
    return fetchTicket.pipe(
      Effect.tap((t) => Effect.sync(() => void (started === generation && (cached = t)))),
      Effect.onExit((exit) =>
        Effect.sync(() => void (flight === mine && (flight = null))).pipe(Effect.andThen(Deferred.done(mine, exit))),
      ),
      Effect.forkDetach,
      Effect.andThen(Deferred.await(mine)),
    )
  })
  return {
    get: Effect.suspend(() =>
      cached !== null && cached.expiresAt - now() > RENEW_BEFORE_MS
        ? Effect.succeed(cached.ticket)
        : Effect.map(fetchShared, (t) => t.ticket),
    ),
    clear: () => {
      generation++
      cached = null
      flight = null
    },
  }
}

/** JSON for a header: header values are Latin-1, so every non-ASCII character becomes a \uXXXX escape (still JSON). */
const headerJson = (value: unknown) =>
  JSON.stringify(value).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)

const send = (
  url: string,
  headers: Record<string, string>,
  body: Blob,
  onProgress: UploadProgress | undefined,
): Promise<{ status: number; text: string }> => {
  if (typeof XMLHttpRequest === "undefined")
    return fetch(url, { method: "POST", headers, body }).then(async (res) => {
      onProgress?.(1)
      return { status: res.status, text: await res.text() }
    })
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", url)
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total)
    xhr.onload = () => (onProgress?.(1), resolve({ status: xhr.status, text: xhr.responseText }))
    xhr.onerror = () => reject(new Error("network"))
    xhr.send(body)
  })
}

const messageOf = (text: string, status: number) => {
  try {
    const m = (JSON.parse(text) as { message?: unknown }).message
    if (typeof m === "string") return m
  } catch {}
  return `The server answered ${status}.`
}

/** `POST /api/media`: the raw bytes with the bearer token, the type in `Content-Type` and `meta` in `X-Nawah-Media`. */
export const uploadMedia = (
  baseUrl: string,
  token: string | null,
  file: Blob,
  meta: MediaUpload,
  onProgress?: UploadProgress,
): Effect.Effect<Media, ClientFailure> =>
  Effect.tryPromise({
    try: () =>
      send(
        `${baseUrl}/api/media`,
        {
          "content-type": file.type || "application/octet-stream",
          "x-nawah-media": headerJson(meta),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        file,
        onProgress,
      ),
    catch: () => new Offline({ message: tClient("fail.offline") }),
  }).pipe(
    Effect.flatMap(({ status, text }): Effect.Effect<Media, ClientFailure> => {
      if (status === 401) return Effect.fail(new Unauthenticated())
      if (status === 429) return Effect.fail(new RateLimited({ retryAfterMs: 60_000 }))
      if (status < 200 || status >= 300) return Effect.fail(new Invalid({ message: messageOf(text, status) }))
      return Effect.try(() => JSON.parse(text) as unknown).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(Media)),
        Effect.mapError(() => new Invalid({ message: tClient("fail.unexpected") })),
      )
    }),
  )
