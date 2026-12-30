import { Forbidden, Invalid, STICKER_MOVED, type Sticker, type StickerSpan } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { dedupe } from "../util.ts"

// Plain-SQL pieces of stickers that the message services share with `StickerService`.

export interface StickerRow {
  readonly id: string
  readonly packId: string
  readonly mediaId: string
  readonly format: string
  readonly width: number | null
  readonly height: number | null
  readonly name: string
  readonly tags: ReadonlyArray<string>
  readonly soundMediaId: string | null
  readonly soundMs: number | null
}

export const STICKER_COLUMNS =
  "s.id, s.pack_id, s.media_id, s.format, s.width, s.height, s.name, s.tags, s.sound_media_id, s.sound_ms"

export const toSticker = (r: StickerRow): Sticker =>
  ({
    id: r.id,
    packId: r.packId,
    mediaId: r.mediaId,
    format: r.format,
    width: r.width,
    height: r.height,
    name: r.name,
    tags: r.tags,
    soundMediaId: r.soundMediaId,
    soundMs: r.soundMs,
  }) as Sticker

/** Pack `p` still exists for people: not deleted, and its owner or Group is still there (a deleted Group isn't). */
export const packLive = (sql: SqlClient.SqlClient) =>
  sql`(p.deleted_at IS NULL AND (p.owner_id IS NOT NULL OR p.group_id IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM deleted_groups d WHERE d.deleted_group_id = p.group_id))`

/** Stickers by id, deleted ones too: what messages, reactions and saved stickers point at keeps showing. */
export const loadStickers = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, ids: ReadonlyArray<string>) {
  if (ids.length === 0) return new Map<string, Sticker>()
  const rows = yield* sql<StickerRow>`
    SELECT ${sql.unsafe(STICKER_COLUMNS)} FROM stickers s WHERE ${sql.in("s.id", dedupe(ids))}`
  return new Map(rows.map((r) => [r.id, toSticker(r)]))
})

/**
 * `viewer` can read message `m`: in the conversation, or, in a channel, by the channel's own rule (public, subscribed,
 * or through a linked Group within the topics its link shows).
 */
const readable = (sql: SqlClient.SqlClient, viewer: string) => sql`(m.deleted_at IS NULL AND (
  EXISTS (
    SELECT 1 FROM participants pa JOIN conversations c ON c.id = pa.conversation_id AND c.kind <> 'channel'
    WHERE pa.conversation_id = m.conversation_id AND pa.member_id = ${viewer})
  OR EXISTS (
    SELECT 1 FROM channels ch WHERE ch.conversation_id = m.conversation_id AND (
      ch.visibility = 'public'
      OR EXISTS (SELECT 1 FROM channel_members cm WHERE cm.channel_id = ch.id AND cm.member_id = ${viewer})
      OR EXISTS (
        SELECT 1 FROM channel_links cl JOIN group_members gm ON gm.group_id = cl.group_id AND gm.member_id = ${viewer}
        WHERE cl.channel_id = ch.id AND (cl.topic_ids IS NULL OR (
          CASE WHEN m.thread_root_id IS NULL THEN m.tags
               ELSE (SELECT root.tags FROM messages root WHERE root.id = m.thread_root_id) END
        )[1] IN (SELECT jsonb_array_elements_text(cl.topic_ids))))))))`

/**
 * The stickers among `ids` that `viewer` may use: in a pack of theirs, of a Group they are in or shared by link; saved;
 * or in a message or reaction they can read. An id that is missing from the answer may or may not exist: callers
 * answer `NOT_VISIBLE` either way.
 */
export const visibleStickers = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  viewer: string,
  ids: ReadonlyArray<string>,
) {
  if (ids.length === 0) return new Map<string, Sticker>()
  const rows = yield* sql<StickerRow>`
    SELECT ${sql.unsafe(STICKER_COLUMNS)} FROM stickers s JOIN sticker_packs p ON p.id = s.pack_id
    WHERE ${sql.in("s.id", dedupe(ids))} AND NOT EXISTS (SELECT 1 FROM withheld wh WHERE wh.item_id = s.id) AND (
      (s.deleted_at IS NULL AND ${packLive(sql)} AND (
        p.owner_id = ${viewer} OR p.share = 'link'
        OR EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = p.group_id AND gm.member_id = ${viewer})))
      OR EXISTS (SELECT 1 FROM saved_stickers sv WHERE sv.sticker_id = s.id AND sv.person_id = ${viewer})
      OR EXISTS (
        SELECT 1 FROM messages m
        WHERE m.stickers <> '[]'::jsonb
          AND m.stickers @> jsonb_build_array(jsonb_build_object('stickerId', s.id)) AND ${readable(sql, viewer)})
      OR EXISTS (
        SELECT 1 FROM reactions r JOIN messages m ON m.id = r.message_id
        WHERE r.sticker_id = s.id AND ${readable(sql, viewer)}))`
  return new Map(rows.map((r) => [r.id, toSticker(r)]))
})

/** The same words for a sticker that is hidden and one that doesn't exist, so an id can't be probed. */
export const NOT_VISIBLE = new Forbidden({ message: "You can't use this sticker" })

/**
 * The spans to store for a body `sender` writes, in order: inside it, not overlapping, each over its sticker's
 * fallback, and only stickers the sender can see. `was` is the message before an edit: a sticker already in it may
 * keep the fallback it was sent with, though its tags have changed since.
 */
export const checkSpans = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  sender: string,
  body: string,
  spans: ReadonlyArray<StickerSpan>,
  was?: { readonly body: string; readonly stickers: ReadonlyArray<StickerSpan> },
) {
  if (spans.length === 0) return []
  const sorted = spans
    .map(({ stickerId, start, end }): StickerSpan => ({ stickerId, start, end }))
    .sort((a, b) => a.start - b.start)
  if (sorted.some((s, i) => s.start >= s.end || s.end > body.length || (i > 0 && s.start < sorted[i - 1]!.end)))
    return yield* new Invalid({ message: "Stickers must be inside the text and not overlap" })
  const visible = yield* visibleStickers(
    sql,
    sender,
    sorted.map((s) => s.stickerId),
  ).pipe(Effect.orDie)
  // Before the text is compared: a mismatch says something about the sticker.
  if (sorted.some((s) => !visible.has(s.stickerId))) return yield* NOT_VISIBLE
  const before = new Set((was?.stickers ?? []).map((s) => `${s.stickerId} ${was!.body.slice(s.start, s.end)}`))
  for (const s of sorted) {
    const text = body.slice(s.start, s.end)
    if (text !== visible.get(s.stickerId)!.tags[0] && !before.has(`${s.stickerId} ${text}`))
      return yield* new Invalid({ message: STICKER_MOVED })
  }
  return sorted
})
