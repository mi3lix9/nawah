import {
  Invalid,
  RateLimited,
  type Media,
  type MediaTicket,
  type MediaUpload,
  type PersonId,
  type SessionId,
} from "@nawah/contracts"
import { cleanPhoto } from "@nawah/templates"
import { Context, Effect, Layer, Ref } from "effect"
import { SqlClient } from "effect/sql"
import { type MediaRow, MEDIA_COLUMNS, toMedia } from "../messages/content.ts"
import { evidenceFor, onlyEvidence } from "../reports/files.ts"
import { notWithheld } from "../reports/withheld.ts"
import { storyShown, storyVisible } from "../stories/visibility.ts"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { newId, now, randomToken, sha256 } from "../util.ts"
import { cleanVideo } from "./cleanVideo.ts"
import { fetchImage, fetchPageFile, remoteName, sniffImage } from "./proxy.ts"
import { MediaStore, type StoredFile } from "./MediaStore.ts"
import { Remote } from "./Remote.ts"

export const UPLOADS_PER_MINUTE = 30
/** Images fetched for a Bot's pages, counted apart from its uploads: three full pages (MAX_PAGE_IMAGES) a minute. */
export const PAGE_IMAGES_PER_MINUTE = 90
export const TICKET_TTL_MS = 60 * 60_000
const SNIFFED = new Set("image/jpeg image/png image/webp image/gif".split(" "))
/** How long a remote image is served from the cache before it is fetched again. */
export const REMOTE_TTL_MS = 24 * 60 * 60_000

const URL_KEY = "url-"
/** The `source_url_hash` a remote image's storage key is made of; null for an upload's key. */
export const urlHashOf = (key: string) => (key.startsWith(URL_KEY) ? key.slice(URL_KEY.length) : null)

/** Until the transaction ends, nobody else stores or deletes the file at `key`. */
export const lockStoredFile = (sql: SqlClient.SqlClient, key: string) =>
  sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`

const kindOf = (contentType: string): Media["kind"] =>
  contentType.startsWith("image/")
    ? "image"
    : contentType.startsWith("video/")
      ? "video"
      : contentType.startsWith("audio/")
        ? "audio"
        : "file"

/** Types a camera writes and this can take apart; GIF and WebM hold no place (specs/data-cleanup/SPEC.md §4). */
const CLEANED = /^(image\/(jpeg|png|webp)|video\/(?!webm$|ogg$|x-matroska$).*)$/

/**
 * A photo or video without where and when it was taken and with what. One that can't be read is stored as it came:
 * refusing it would lose pictures other apps still show. A file stays byte for byte.
 */
const withoutPlace = Effect.fnUntraced(function* (kind: Media["kind"], contentType: string, bytes: Uint8Array) {
  if ((kind !== "image" && kind !== "video") || !CLEANED.test(contentType)) return bytes
  const clean = kind === "image" ? (cleanPhoto(bytes, "look")?.bytes ?? null) : cleanVideo(bytes)
  if (clean === null) yield* Effect.logWarning(`an upload of ${contentType} couldn't be read: its metadata stays in it`)
  return clean ?? bytes
})

export interface MediaFile {
  readonly media: MediaRow & { readonly storageKey: string }
  readonly file: StoredFile
}

export class MediaService extends Context.Service<
  MediaService,
  {
    /** Counts one upload against the member's 30 a minute. */
    admit(memberId: string): Effect.Effect<void, RateLimited>
    /** Checks and stores uploaded bytes, a photo or video without its hidden metadata. Invalid when they are empty or aren't what they say they are. */
    upload(memberId: string, contentType: string, bytes: Uint8Array, meta: MediaUpload): Effect.Effect<Media, Invalid>
    ticket(personId: PersonId, sessionId: SessionId): Effect.Effect<MediaTicket>
    /** The file `ticket` may read (its owner is the uploader, or in a conversation with an undeleted message using it, or may see a story using it, or it is a link preview's image or a sticker's file or sound), else null. */
    open(ticket: string, mediaId: string): Effect.Effect<MediaFile | null>
    /** A remote image fetched through the proxy and kept (one row per URL, refetched after 24 h). */
    fromUrl(memberId: string, url: string): Effect.Effect<MediaRow, Invalid | RateLimited>
    /** `fromUrl` for an image in a Bot's page: at most `maxBytes`, under a rate limit of its own. */
    pageImage(memberId: string, url: string, maxBytes: number): Effect.Effect<MediaRow, Invalid | RateLimited>
    /** The same for a library file, fetched once: its address names an exact version. */
    pageFile(
      memberId: string,
      url: string,
      kind: "script" | "style",
      maxBytes: number,
    ): Effect.Effect<MediaRow, Invalid | RateLimited>
  }
>()("@nawah/server/media/MediaService") {
  static readonly layer = Layer.effect(
    MediaService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { rules } = yield* OwnerSettingsRef
      const workspace = yield* Workspace
      const store = yield* MediaStore
      const remote = yield* Remote
      const windows = yield* Ref.make(new Map<string, Array<number>>())

      const count = Effect.fnUntraced(function* (key: string, perMinute: number) {
        const t = yield* now
        const result = yield* Ref.modify(windows, (m) => {
          const recent = (m.get(key) ?? []).filter((s) => t - s < 60_000)
          const next = new Map(m)
          if (recent.length >= perMinute) return [{ retryAfterMs: 60_000 - (t - recent[0]!) }, next] as const
          next.set(key, [...recent, t])
          return [null, next] as const
        })
        if (result) return yield* new RateLimited(result)
      })
      const admit = Effect.fn("MediaService.admit")((memberId: string) => count(memberId, UPLOADS_PER_MINUTE))

      const upload = Effect.fn("MediaService.upload")(function* (
        memberId: string,
        rawType: string,
        sent: Uint8Array,
        meta: MediaUpload,
      ) {
        const contentType = rawType.split(";")[0]!.trim().toLowerCase() || "application/octet-stream"
        // An image type we can't sniff (svg, bmp, tiff, ...) is only ever a file: stored, and served as a download.
        const sniffable = SNIFFED.has(contentType)
        const kind = contentType.startsWith("image/") && !sniffable ? "file" : (meta.kind ?? kindOf(contentType))
        if (sent.length === 0) return yield* new Invalid({ message: "The file is empty" })
        // The announced type must match the bytes for the images we sniff: the client's word isn't enough.
        if (sniffable && sniffImage(sent) !== contentType)
          return yield* new Invalid({ message: `The file is not a ${contentType} image` })
        const fits = { image: "image/", video: "video/", audio: "audio/", voice: "audio/", file: "" }[kind]
        if (!contentType.startsWith(fits)) return yield* new Invalid({ message: `A ${kind} can't be ${contentType}` })
        if (meta.waveform?.some((v) => v > 31)) return yield* new Invalid({ message: "Waveform levels are 0 to 31" })
        const bytes = yield* withoutPlace(kind, contentType, sent)
        const id = newId("md")
        // The row first: if the store then fails, `MediaSweeper` finds it. A file without a row would stay for ever.
        yield* sql`
          INSERT INTO media (id, uploader_id, kind, content_type, name, size, width, height, duration_ms, waveform, storage_key, created_at)
          VALUES (${id}, ${memberId}, ${kind}, ${contentType}, ${meta.name}, ${bytes.length}, ${meta.width ?? null},
                  ${meta.height ?? null}, ${meta.durationMs ?? null}, ${meta.waveform ? JSON.stringify(meta.waveform) : null}::jsonb,
                  ${id}, ${yield* now})`.pipe(Effect.orDie)
        yield* store.put(id, bytes)
        return toMedia({
          id,
          kind,
          contentType,
          name: meta.name,
          size: bytes.length,
          width: meta.width ?? null,
          height: meta.height ?? null,
          durationMs: meta.durationMs ?? null,
          waveform: meta.waveform ?? null,
        })
      })

      const ticket = Effect.fn("MediaService.ticket")(function* (personId: PersonId, sessionId: SessionId) {
        const t = yield* now
        const value = randomToken()
        yield* sql`DELETE FROM media_tickets WHERE expires_at <= ${t}`.pipe(Effect.orDie)
        yield* sql`INSERT INTO media_tickets (ticket_hash, person_id, session_id, expires_at)
                   VALUES (${sha256(value)}, ${personId}, ${sessionId}, ${t + TICKET_TTL_MS})`.pipe(Effect.orDie)
        return { ticket: value, expiresAt: t + TICKET_TTL_MS }
      })

      const open = Effect.fn("MediaService.open")(function* (ticketValue: string, mediaId: string) {
        const t = yield* now
        const [who] = yield* sql<{ personId: string }>`
          SELECT k.person_id FROM media_tickets k JOIN sessions s ON s.id = k.session_id
          WHERE k.ticket_hash = ${sha256(ticketValue)} AND k.expires_at > ${t} AND s.expires_at > ${t}
            AND ${workspace.isMember(sql`k.person_id`)}`.pipe(Effect.orDie)
        if (!who) return null
        const [media] = yield* sql<MediaRow & { storageKey: string }>`
          SELECT ${sql.unsafe(MEDIA_COLUMNS)}, storage_key FROM media m
          WHERE m.id = ${mediaId} AND ((m.uploader_id = ${who.personId} AND NOT ${onlyEvidence(sql)}) OR EXISTS (
            SELECT 1 FROM message_media mm
            JOIN messages x ON x.id = mm.message_id AND x.deleted_at IS NULL
              AND ${notWithheld(sql, sql`x.id`, sql`x.author_id`, who.personId)}
            JOIN participants p ON p.conversation_id = x.conversation_id AND p.member_id = ${who.personId}
            WHERE mm.media_id = m.id AND ${workspace.conversationShown(sql`x.conversation_id`)}
              -- A subscriber is a participant of the channel too.
              AND (${rules.channels} OR NOT EXISTS (SELECT 1 FROM channels c WHERE c.conversation_id = x.conversation_id)))
          OR EXISTS (
            -- A channel's media is readable by whoever can read the channel: public, or through a linked Group.
            SELECT 1 FROM message_media mm
            JOIN messages x ON x.id = mm.message_id AND x.deleted_at IS NULL
              AND ${notWithheld(sql, sql`x.id`, sql`x.author_id`, who.personId)}
            JOIN channels ch ON ch.conversation_id = x.conversation_id
            WHERE ${rules.channels} AND mm.media_id = m.id AND (ch.visibility = 'public' OR EXISTS (
              SELECT 1 FROM channel_links cl JOIN group_members gm ON gm.group_id = cl.group_id AND gm.member_id = ${who.personId}
              WHERE cl.channel_id = ch.id AND ${workspace.groupShown(sql`cl.group_id`)})))
          -- A link preview's image: a public page's picture, its id only in previews, so anyone signed in.
          OR EXISTS (SELECT 1 FROM link_previews lp WHERE lp.image_media_id = m.id)
          -- A sticker's file or sound (deleted ones too, for the messages that show them): anyone signed in.
          OR EXISTS (SELECT 1 FROM stickers k WHERE k.media_id = m.id AND NOT EXISTS (
            SELECT 1 FROM withheld wh WHERE wh.item_id = k.id))
          -- A report's copy: for who may read the report.
          OR ${evidenceFor(sql, who.personId, yield* workspace.ownerId)}
          OR EXISTS (SELECT 1 FROM stickers k WHERE k.sound_media_id = m.id)
          -- Media of a story: whoever may see the story now, or the kept story on a profile.
          OR EXISTS (
            SELECT 1 FROM stories s
            WHERE s.media_id = m.id AND ${storyShown(sql, t)} AND ${storyVisible(sql, who.personId, workspace.groupShown)}))`.pipe(
          Effect.orDie,
        )
        if (!media) return null
        const file = yield* store.open(media.storageKey)
        return file ? { media, file } : null
      })

      const keepRemote = Effect.fnUntraced(function* (
        memberId: string,
        url: string,
        admitted: Effect.Effect<void, RateLimited>,
        get: Effect.Effect<{ readonly bytes: Uint8Array; readonly contentType: string }, Invalid, Remote>,
        { kind = "image", ttl = REMOTE_TTL_MS }: { readonly kind?: "image" | "file"; readonly ttl?: number } = {},
      ) {
        const hash = sha256(url)
        const t = yield* now
        const [cached] = yield* sql<MediaRow & { fetchedAt: number }>`
          SELECT ${sql.unsafe(MEDIA_COLUMNS)}, fetched_at FROM media WHERE source_url_hash = ${hash}`.pipe(Effect.orDie)
        if (cached && cached.fetchedAt > t - ttl) {
          if (ttl === REMOTE_TTL_MS) return cached
          // Kept for good, so it may be old and unused: from now on it counts as just fetched, and the sweep leaves it to
          // whoever asked (`unusedMedia`). No row: the sweep was first, and it is fetched again.
          const [kept] = yield* sql<MediaRow>`
            UPDATE media SET fetched_at = ${t} WHERE id = ${cached.id} RETURNING ${sql.unsafe(MEDIA_COLUMNS)}`.pipe(
            Effect.orDie,
          )
          if (kept) return kept
        }
        yield* admitted
        const image = yield* get.pipe(Effect.provideService(Remote, remote))
        // Keyed by the URL, so two racing fetches write the same file and never orphan one.
        const key = `${URL_KEY}${hash}`
        const name = remoteName(url)
        // One transaction under the file's lock: `MessagePruner` can't delete the file between the store and the row.
        const [row] = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* lockStoredFile(sql, key)
              yield* store.put(key, image.bytes)
              return yield* sql<MediaRow>`
          INSERT INTO media (id, uploader_id, kind, content_type, name, size, storage_key, source_url_hash, fetched_at, created_at)
          VALUES (${newId("md")}, ${memberId}, ${kind}, ${image.contentType}, ${name}, ${image.bytes.length}, ${key}, ${hash}, ${t}, ${t})
          ON CONFLICT (source_url_hash) DO UPDATE
            SET content_type = EXCLUDED.content_type, size = EXCLUDED.size, fetched_at = EXCLUDED.fetched_at
          RETURNING ${sql.unsafe(MEDIA_COLUMNS)}`
            }),
          )
          .pipe(Effect.orDie)
        return row!
      })
      const fromUrl = Effect.fn("MediaService.fromUrl")((memberId: string, url: string) =>
        keepRemote(memberId, url, admit(memberId), fetchImage(url, rules.maxFileMb * 1024 * 1024)),
      )
      const pageImage = Effect.fn("MediaService.pageImage")((memberId: string, url: string, maxBytes: number) =>
        keepRemote(memberId, url, count(`page:${memberId}`, PAGE_IMAGES_PER_MINUTE), fetchImage(url, maxBytes)),
      )
      const pageFile = Effect.fn("MediaService.pageFile")(
        (memberId: string, url: string, kind: "script" | "style", maxBytes: number) =>
          keepRemote(
            memberId,
            url,
            count(`page:${memberId}`, PAGE_IMAGES_PER_MINUTE),
            fetchPageFile(url, kind, maxBytes),
            { kind: "file", ttl: Number.POSITIVE_INFINITY },
          ),
      )

      return MediaService.of({ admit, upload, ticket, open, fromUrl, pageImage, pageFile })
    }),
  )
}
