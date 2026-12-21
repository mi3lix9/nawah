import type { ConnectionKind } from "@nawah/contracts"
import { Effect, Option, Schema, Stream } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { timingSafeEqual } from "node:crypto"
import { ConnectionService, type ConnectionRow } from "./ConnectionService.ts"

/** Largest inbound body: a long email with its text part. */
export const MAX_HOOK_BODY = 256 * 1024

export const fail = (status: number, error: string, message: string, headers?: Record<string, string>) =>
  HttpServerResponse.jsonUnsafe({ error, message }, { status, ...(headers ? { headers } : {}) })

const sameSecret = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/**
 * The Connection named by `:id/:key` in the path, when it is of `kind` and the key is its own. A wrong id, key or kind
 * all look the same (null: answer 404), so the URL can't be guessed piece by piece.
 */
export const hookConnection = (kind: ConnectionKind) =>
  Effect.gen(function* () {
    const { id, key } = yield* HttpRouter.params
    if (!id || !key) return null
    const c: ConnectionRow | null = yield* (yield* ConnectionService).row(id)
    return c && c.kind === kind && sameSecret(c.hookKey, key) ? c : null
  })

/**
 * The body as text, read as a stream and given up as soon as it passes `max` bytes (a declared `content-length` past
 * it isn't read at all): null when too big or unreadable.
 */
export const cappedText = (max: number) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest
    const declared = Number(request.headers["content-length"] ?? Number.NaN)
    if (Number.isFinite(declared) && declared > max) return null
    const chunks: Array<Uint8Array> = []
    let size = 0
    yield* Stream.runForEachWhile(request.stream, (chunk) =>
      Effect.sync(() => {
        size += chunk.byteLength
        if (size > max) return false
        chunks.push(chunk)
        return true
      }),
    )
    if (size > max) return null
    return new TextDecoder().decode(Buffer.concat(chunks))
  }).pipe(Effect.orElseSucceed(() => null))

/** The caller's IP: the first `x-forwarded-for` hop when the proxy in front is trusted, else the socket's address. */
export const clientIp = (trustProxy: boolean) =>
  Effect.map(HttpServerRequest.HttpServerRequest, (request) => {
    const forwarded = trustProxy ? request.headers["x-forwarded-for"]?.split(",")[0]?.trim() : undefined
    return forwarded || Option.getOrElse(request.remoteAddress, () => "unknown")
  })

/** The body as `schema`, or null when it is too big, not JSON or not that shape. Any content type: widgets send text/plain. */
export const jsonBody = <S extends Schema.Top>(schema: S) =>
  Effect.gen(function* () {
    const text = yield* cappedText(MAX_HOOK_BODY)
    if (text === null) return null
    const raw = yield* Effect.try({ try: () => JSON.parse(text) as unknown, catch: () => null }).pipe(
      Effect.orElseSucceed(() => undefined),
    )
    if (raw === undefined) return null
    return yield* Schema.decodeUnknownEffect(schema)(raw).pipe(
      Effect.map((v): S["Type"] | null => v),
      Effect.orElseSucceed(() => null),
    )
  })

/** `?since=` as millis: only what is newer. Absent or not a number: everything (-1). */
export const sinceParam = Effect.map(HttpServerRequest.HttpServerRequest, (request) => {
  const raw = new URL(request.url, "http://localhost").searchParams.get("since")
  const n = raw === null || raw === "" ? Number.NaN : Number(raw)
  return Number.isFinite(n) ? n : -1
})

/** What a refused inbound message answers: 429 past a limit, else 409 (the Connection is off, or the message empty). */
export const refused = (e: { readonly _tag: string }, offMessage: string, headers?: Record<string, string>) =>
  e._tag === "RateLimited"
    ? fail(429, "RateLimited", "Too many messages, try again later", { ...headers, "retry-after": "60" })
    : fail(409, "Invalid", offMessage, headers)
