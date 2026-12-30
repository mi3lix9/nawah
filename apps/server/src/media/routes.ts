import { MediaUpload } from "@nawah/contracts"
import { Data, Effect, Layer, Schema, Stream } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { AuthService } from "../auth/AuthService.ts"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { liveConnector, resolveThread } from "../mcp/mcp.ts"
import { T3_THREAD_HEADER } from "../mcp/routes.ts"
import { asPerson } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { MediaService } from "./MediaService.ts"

class TooBig extends Data.TaggedError("TooBig") {}

const fail = (status: number, message: string, headers?: Record<string, string>) =>
  HttpServerResponse.jsonUnsafe({ error: status === 429 ? "RateLimited" : "Invalid", message }, { status, headers })

/** Only these are shown inline; anything else (html, svg, pdf, ...) is a download, so an upload can't run in our origin. */
const INLINE = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/apng",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/webm",
  "audio/wav",
  "audio/x-wav",
  "audio/aac",
])

/** The member behind `Authorization: Bearer`: a session token (a person), or a connector's token plus its T3 thread (a Bot). */
const caller = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const token = /^Bearer (.+)$/.exec(request.headers["authorization"] ?? "")?.[1]
  if (!token) return null
  const person = yield* (yield* AuthService).authenticate(token).pipe(Effect.option)
  if (person._tag === "Some") return person.value as string
  const connectorId = yield* liveConnector(token)
  if (connectorId === null) return null
  const thread = request.headers[T3_THREAD_HEADER]?.trim() || null
  const bot = yield* resolveThread(connectorId, thread, false)
  // Like the MCP tools: a Bot uploads only while Nawah runs a turn of it in this thread, and never in a summary turn.
  return bot?.inFlight && !bot.summary ? bot.botId : null
})

/** `POST /api/media`: raw bytes in, `Media` out (201), at most `maxFileMb` (`NAWAH_MAX_FILE_MB`). */
const upload = (maxFileMb: number) => {
  const maxBytes = maxFileMb * 1024 * 1024
  const tooBig = fail(413, `Files can be up to ${maxFileMb} MB`)
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest
    const media = yield* MediaService
    const member = yield* caller
    if (member === null) return HttpServerResponse.empty({ status: 401 })
    // A Bot's owner was asked by `resolveThread`.
    if (member.startsWith("p_")) yield* (yield* Workspace).requireActs(asPerson(member))
    // Refused before a byte is read: a stranger's body is never read, and the size and rate come first.
    if (Number(request.headers["content-length"] ?? 0) > maxBytes) return tooBig
    yield* media.admit(member)
    const meta = Schema.decodeUnknownOption(Schema.fromJsonString(MediaUpload))(request.headers["x-nawah-media"])
    if (meta._tag === "None") return fail(400, "Missing or bad X-Nawah-Media header")
    // shortcut: the body is buffered in memory (at most `maxFileMb`), upgrade to streaming into the store if uploads grow.
    const chunks: Array<Uint8Array> = []
    let size = 0
    yield* request.stream.pipe(
      Stream.runForEach((chunk) => {
        size += chunk.length
        if (size > maxBytes) return Effect.fail(new TooBig())
        chunks.push(chunk)
        return Effect.void
      }),
    )
    const saved = yield* media.upload(
      member,
      request.headers["content-type"] ?? "",
      new Uint8Array(Buffer.concat(chunks)),
      meta.value,
    )
    return HttpServerResponse.jsonUnsafe(saved, { status: 201 })
  }).pipe(
    Effect.catchTags({
      TooBig: () => Effect.succeed(tooBig),
      Invalid: (e) => Effect.succeed(fail(400, e.message)),
      Forbidden: (e) => Effect.succeed(fail(403, e.message)),
      RateLimited: (e) =>
        Effect.succeed(
          fail(429, "Too many uploads, wait a moment", { "retry-after": String(Math.ceil(e.retryAfterMs / 1000)) }),
        ),
    }),
    // A body that breaks off is the sender's problem.
    Effect.catchTag("HttpServerError", () => Effect.succeed(fail(400, "The upload was cut off"))),
  )
}

/** `bytes=a-b`, `a-` or `-n` against a file of `size` bytes: [start, end] inclusive, "full" to ignore the header, null if unsatisfiable. */
const parseRange = (header: string | undefined, size: number): readonly [number, number] | "full" | null => {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? "")
  if (!m || (m[1] === "" && m[2] === "")) return "full"
  const [first, last] = [m[1]!, m[2]!]
  const start = first === "" ? Math.max(size - Number(last), 0) : Number(first)
  const end = first === "" || last === "" ? size - 1 : Math.min(Number(last), size - 1)
  return start >= size || start > end ? null : [start, end]
}

/** `GET /api/media/:id?ticket=`: the bytes (206 for a range). Whoever may not read the file gets 404. */
const serve = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const { id } = yield* HttpRouter.params
  const ticket = new URL(request.url, "http://localhost").searchParams.get("ticket")
  const found = ticket && id ? yield* (yield* MediaService).open(ticket, id) : null
  if (!found) return HttpServerResponse.empty({ status: 404 })
  const { media, file } = found
  const inline = INLINE.has(media.contentType)
  const headers: Record<string, string> = {
    "content-type": inline ? media.contentType : "application/octet-stream",
    "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox",
    "accept-ranges": "bytes",
    "cache-control": "private, max-age=3600",
  }
  if (!inline)
    headers["content-disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(media.name || "file")}`
  const range = parseRange(request.headers["range"], file.size)
  if (range === null)
    return HttpServerResponse.empty({ status: 416, headers: { ...headers, "content-range": `bytes */${file.size}` } })
  const [start, end] = range === "full" ? [0, file.size - 1] : range
  const body = file.slice(start, end + 1)
  headers["content-length"] = String(end - start + 1)
  if (range !== "full") headers["content-range"] = `bytes ${start}-${end}/${file.size}`
  // A stream, not the slice: Bun throws on `new Response(s3File, init)`, so every photo in an S3 bucket was a 500.
  return HttpServerResponse.fromWeb(new Response(body.stream(), { status: range === "full" ? 200 : 206, headers }))
})

export const MediaRoutes = Layer.unwrap(
  Effect.map(Effect.service(OwnerSettingsRef), ({ rules }) =>
    Layer.mergeAll(
      HttpRouter.add("POST", "/api/media", upload(rules.maxFileMb)),
      HttpRouter.add("GET", "/api/media/:id", serve),
    ),
  ),
)
