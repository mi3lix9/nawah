import { contentSummary } from "@nawah/contracts"
import type {
  LocalId as LocalIdSchema,
  Content,
  MemberId,
  Media,
  MediaId,
  NewContent,
  NewPoll,
  TodoMark,
} from "@nawah/contracts"
import { Effect } from "effect"

export { contentSummary }

import type { SqlClient } from "effect/sql"

/** A message's content as stored (`messages.content`) plus what the readers' views need besides it. */
export interface ContentRow {
  readonly id: string
  readonly content: NewContent | null
  readonly deletedAt: number | null
  readonly pollClosedAt: number | null
}

export interface MediaRow {
  readonly id: string
  readonly kind: Media["kind"]
  readonly contentType: string
  readonly name: string
  readonly size: number
  readonly width: number | null
  readonly height: number | null
  readonly durationMs: number | null
  readonly waveform: ReadonlyArray<number> | null
}
export const MEDIA_COLUMNS = "id, kind, content_type, name, size, width, height, duration_ms, waveform"

export const toMedia = (r: MediaRow): Media => ({
  id: r.id as MediaId,
  kind: r.kind,
  contentType: r.contentType,
  name: r.name,
  size: r.size,
  width: r.width,
  height: r.height,
  durationMs: r.durationMs,
  waveform: r.waveform,
})

type LocalId = typeof LocalIdSchema.Type

interface Vote {
  readonly messageId: string
  readonly optionId: string
  readonly memberId: string
}

/** The options a reader voted for, in the poll's order. */
export const mineOf = (
  poll: NewPoll,
  votes: ReadonlyArray<Pick<Vote, "optionId" | "memberId">>,
  viewer: string | null,
) =>
  viewer === null
    ? []
    : poll.options.filter((o) => votes.some((v) => v.optionId === o.id && v.memberId === viewer)).map((o) => o.id)

/** Content as readers get it. `votes` are this poll's; an anonymous poll never lists who voted. */
const build = (
  row: ContentRow & { readonly content: NewContent },
  viewer: string | null,
  media: ReadonlyMap<string, MediaRow>,
  votes: ReadonlyArray<Vote>,
  marks: ReadonlyArray<TodoMark>,
): Content => {
  const c = row.content
  switch (c._tag) {
    case "media":
      return {
        _tag: "media",
        items: c.items.flatMap((i) => {
          const m = i._tag === "upload" ? media.get(i.mediaId) : undefined
          return m ? [toMedia(m)] : []
        }),
      }
    case "poll":
      return {
        _tag: "poll",
        poll: c.poll,
        tallies: c.poll.options.map((o) => {
          const of = votes.filter((v) => v.optionId === o.id)
          return {
            optionId: o.id,
            count: of.length,
            memberIds: c.poll.anonymous ? [] : of.map((v) => v.memberId as MemberId),
          }
        }),
        voters: new Set(votes.map((v) => v.memberId)).size,
        mine: mineOf(c.poll, votes, viewer),
        closed: row.pollClosedAt !== null,
      }
    case "todo":
      return { _tag: "todo", todo: c.todo, done: marks }
    default:
      return c
  }
}

/** The content of each message in `rows` as `viewer` sees it, with media, votes and marks loaded in one query each. */
export const loadContents = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  rows: ReadonlyArray<ContentRow>,
  viewer: string | null,
) {
  const live = rows.filter((r): r is ContentRow & { content: NewContent } => r.content !== null && r.deletedAt === null)
  const out = new Map<string, Content>()
  if (live.length === 0) return out
  const mediaIds = [
    ...new Set(
      live.flatMap((r) =>
        r.content._tag === "media" ? r.content.items.flatMap((i) => (i._tag === "upload" ? [i.mediaId] : [])) : [],
      ),
    ),
  ]
  const of = (tag: NewContent["_tag"]) => live.filter((r) => r.content._tag === tag).map((r) => r.id)
  const [pollIds, todoIds] = [of("poll"), of("todo")]
  const media =
    mediaIds.length === 0
      ? []
      : yield* sql<MediaRow>`SELECT ${sql.unsafe(MEDIA_COLUMNS)} FROM media WHERE ${sql.in("id", mediaIds)}`
  const votes =
    pollIds.length === 0
      ? []
      : yield* sql<Vote>`SELECT message_id, option_id, member_id FROM poll_votes WHERE ${sql.in("message_id", pollIds)} ORDER BY member_id`
  const marks =
    todoIds.length === 0
      ? []
      : yield* sql<{ messageId: string; itemId: string; memberId: string; at: number }>`
          SELECT message_id, item_id, member_id, at FROM todo_marks WHERE ${sql.in("message_id", todoIds)} ORDER BY at, item_id`
  const mediaById = new Map(media.map((m) => [m.id, m]))
  for (const r of live)
    out.set(
      r.id,
      build(
        r,
        viewer,
        mediaById,
        votes.filter((v) => v.messageId === r.id),
        marks
          .filter((m) => m.messageId === r.id)
          .map((m) => ({ itemId: m.itemId as LocalId, by: m.memberId as MemberId, at: m.at })),
      ),
    )
  return out
})

// ── summary ─────────────────────────────────────────────────────────────────────────────────────

/** What a content message is called in text: its summary and caption, or just its body when it has no content. */
export const textOf = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  rows: ReadonlyArray<ContentRow & { readonly body: string }>,
) {
  const contents = yield* loadContents(sql, rows, null)
  return new Map(rows.map((r) => [r.id, contents.has(r.id) ? contentSummary(contents.get(r.id)!, r.body) : r.body]))
})

// ── what a sender may send ──────────────────────────────────────────────────────────────────────

const unique = (ids: ReadonlyArray<string>) => new Set(ids).size === ids.length

/** Why `content` is refused before any media is looked up, or null. */
export const contentFault = (c: NewContent): string | null => {
  switch (c._tag) {
    case "contact":
      return c.contact.phone === null && c.contact.email === null && c.contact.memberId === null
        ? "A contact needs a phone, an email or a member"
        : null
    case "poll":
      return unique(c.poll.options.map((o) => o.id)) ? null : "Poll options need different ids"
    case "todo":
      return unique(c.todo.items.map((i) => i.id)) ? null : "To-do items need different ids"
    case "media":
      return unique(c.items.flatMap((i) => (i._tag === "upload" ? [i.mediaId] : [])))
        ? null
        : "The same file is in the album twice"
    case "location":
      return null
  }
}

/** Images and videos mix; files go with files and audio with audio; a voice message is alone. */
export const albumFault = (kinds: ReadonlyArray<Media["kind"]>): string | null => {
  if (kinds.includes("voice")) return kinds.length === 1 ? null : "A voice message is a single item"
  const group = (k: Media["kind"]) => (k === "image" || k === "video" ? "visual" : k)
  return kinds.every((k) => group(k) === group(kinds[0]!)) ? null : "An album can't mix these kinds of files"
}

/** The summary line of content as sent, for the Inbox preview. */
export const storedSummary = (stored: NewContent, media: ReadonlyArray<MediaRow>, body: string) =>
  contentSummary(
    build(
      { id: "", content: stored, deletedAt: null, pollClosedAt: null },
      null,
      new Map(media.map((m) => [m.id, m])),
      [],
      [],
    ),
    body,
  )
