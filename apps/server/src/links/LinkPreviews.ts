import { RateLimited, type LinkPreview } from "@nawah/contracts"
import { Context, Effect, Layer, Ref } from "effect"
import { SqlClient } from "effect/sql"
import { MediaService } from "../media/MediaService.ts"
import { fetchRemote } from "../media/proxy.ts"
import { Remote } from "../media/Remote.ts"
import { type MediaRow, MEDIA_COLUMNS, toMedia } from "../messages/content.ts"
import { now } from "../util.ts"
import { decodePage, parsePageTags } from "./og.ts"

export const PREVIEWS_PER_MINUTE = 60
const FRESH_MS = 24 * 60 * 60_000
/** A page with nothing to show is asked again after an hour. */
const RETRY_MS = 60 * 60_000
/** Enough for a page's <head>; the rest is never read. */
const MAX_PAGE_BYTES = 1024 * 1024

interface PreviewRow {
  readonly url: string
  readonly ok: boolean
  readonly siteName: string
  readonly title: string | null
  readonly description: string | null
  readonly fetchedAt: number
  readonly imageId: string | null
}

const SELECT = (sql: SqlClient.SqlClient) =>
  sql.unsafe(`
  lp.url, lp.ok, lp.site_name, lp.title, lp.description, lp.fetched_at, lp.image_media_id AS image_id`)

const fresh = (r: PreviewRow, t: number) => r.fetchedAt > t - (r.ok ? FRESH_MS : RETRY_MS)

/** The kept previews of `urls` that have something to show, however old: messages show the last one fetched. */
export const loadLinkPreviews = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, urls: ReadonlyArray<string>) {
  const out = new Map<string, LinkPreview>()
  if (urls.length === 0) return out
  const rows = yield* sql<PreviewRow>`
    SELECT ${SELECT(sql)} FROM link_previews lp WHERE lp.ok AND ${sql.in("lp.url", [...new Set(urls)])}`
  const imageIds = rows.flatMap((r) => (r.imageId ? [r.imageId] : []))
  const images =
    imageIds.length === 0
      ? new Map<string, MediaRow>()
      : new Map(
          (yield* sql<MediaRow>`SELECT ${sql.unsafe(MEDIA_COLUMNS)} FROM media WHERE ${sql.in("id", imageIds)}`).map(
            (m) => [m.id, m],
          ),
        )
  for (const r of rows) {
    const image = r.imageId ? images.get(r.imageId) : undefined
    out.set(r.url, {
      url: r.url,
      siteName: r.siteName,
      title: r.title,
      description: r.description,
      image: image ? toMedia(image) : null,
    })
  }
  return out
})

/**
 * Link previews (WhatsApp and Telegram style): a page's Open Graph tags, fetched by the server through the image
 * proxy's rules (https only, no private addresses, 3 redirects, 10 s) and kept a day, with its image kept as media.
 * Viewers never contact the site.
 */
export class LinkPreviews extends Context.Service<
  LinkPreviews,
  {
    /** The page's preview, fetched now unless kept; null when it has nothing to show. 60 a minute per member. */
    preview(memberId: string, url: string): Effect.Effect<LinkPreview | null, RateLimited>
    /** The kept preview: undefined when it must be fetched first. */
    cached(url: string): Effect.Effect<LinkPreview | null | undefined>
  }
>()("@nawah/server/links/LinkPreviews") {
  static readonly layer = Layer.effect(
    LinkPreviews,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const media = yield* MediaService
      const remote = yield* Remote
      const windows = yield* Ref.make(new Map<string, Array<number>>())

      const admit = Effect.fnUntraced(function* (memberId: string) {
        const t = yield* now
        const wait = yield* Ref.modify(windows, (m) => {
          const recent = (m.get(memberId) ?? []).filter((s) => t - s < 60_000)
          const next = new Map(m)
          if (recent.length >= PREVIEWS_PER_MINUTE) return [60_000 - (t - recent[0]!), next] as const
          next.set(memberId, [...recent, t])
          return [null, next] as const
        })
        if (wait !== null) return yield* new RateLimited({ retryAfterMs: wait })
      })

      const cached = Effect.fn("LinkPreviews.cached")(function* (url: string) {
        const t = yield* now
        const [row] = yield* sql<PreviewRow>`SELECT ${SELECT(sql)} FROM link_previews lp WHERE lp.url = ${url}`.pipe(
          Effect.orDie,
        )
        if (!row || !fresh(row, t)) return undefined
        if (!row.ok) return null
        return (yield* loadLinkPreviews(sql, [url]).pipe(Effect.orDie)).get(url) ?? null
      })

      /** The page's tags, or null when it can't be fetched or isn't a page or an image. */
      const fetchTags = (url: string) =>
        fetchRemote(url, {
          accept: "text/html,application/xhtml+xml;q=0.9,image/*;q=0.8",
          maxBytes: MAX_PAGE_BYTES,
          truncate: true,
        }).pipe(
          Effect.provideService(Remote, remote),
          Effect.map((page) => {
            const type = page.contentType?.split(";")[0]!.trim().toLowerCase() ?? ""
            // A link straight to an image previews as that image.
            if (type.startsWith("image/"))
              return { siteName: page.url.hostname.replace(/^www\./, ""), title: null, description: null, image: url }
            if (type !== "" && type !== "text/html" && type !== "application/xhtml+xml") return null
            return parsePageTags(decodePage(page.bytes, page.contentType), page.url)
          }),
          Effect.orElseSucceed(() => null),
        )

      const preview = Effect.fn("LinkPreviews.preview")(function* (memberId: string, url: string) {
        const kept = yield* cached(url)
        if (kept !== undefined) return kept
        yield* admit(memberId)
        const tags = yield* fetchTags(url)
        const image =
          tags?.image != null
            ? yield* media.fromUrl(memberId, tags.image).pipe(
                Effect.map((m) => m.id),
                Effect.orElseSucceed(() => null),
              )
            : null
        const ok = tags !== null && (tags.title !== null || tags.description !== null || image !== null)
        const t = yield* now
        yield* sql`
          INSERT INTO link_previews (url, ok, site_name, title, description, image_media_id, fetched_at)
          VALUES (${url}, ${ok}, ${tags?.siteName ?? ""}, ${tags?.title ?? null}, ${tags?.description ?? null}, ${image}, ${t})
          ON CONFLICT (url) DO UPDATE SET ok = EXCLUDED.ok, site_name = EXCLUDED.site_name, title = EXCLUDED.title,
            description = EXCLUDED.description, image_media_id = EXCLUDED.image_media_id, fetched_at = EXCLUDED.fetched_at`.pipe(
          Effect.orDie,
        )
        if (!ok) return null
        return (yield* loadLinkPreviews(sql, [url]).pipe(Effect.orDie)).get(url) ?? null
      })

      return LinkPreviews.of({ preview, cached })
    }),
  )
}
