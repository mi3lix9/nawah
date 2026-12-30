import { Effect } from "effect"
import { SqlClient, type Statement } from "effect/sql"
import { now } from "../util.ts"
import { REMOTE_TTL_MS } from "./MediaService.ts"

/**
 * Nothing uses the file `m` (a row of `media`). Every column that names a file is asked here, and nowhere else.
 * The statement starts with `WITH ${pendingActions(sql)}`: a Bot's upload may wait in an open Approval for its owner's yes.
 */
export const unusedMedia = (sql: SqlClient.SqlClient, t: number) => sql`(
  -- A web image fetched within the day may be handed out again from the cache, so it stays; so does a page's library file
  -- handed out within the day (MediaService.pageFile), whose page takes it a moment later.
  (m.fetched_at IS NULL OR m.fetched_at < ${t - REMOTE_TTL_MS})
  AND NOT EXISTS (SELECT 1 FROM message_media x WHERE x.media_id = m.id)
  AND NOT EXISTS (SELECT 1 FROM stories s WHERE s.media_id = m.id)
  AND NOT EXISTS (SELECT 1 FROM link_previews lp WHERE lp.image_media_id = m.id)
  AND NOT EXISTS (SELECT 1 FROM stickers k WHERE k.media_id = m.id)
  AND NOT EXISTS (SELECT 1 FROM stickers k WHERE k.sound_media_id = m.id)
  -- The evidence of a report, for as long as the report is kept.
  AND NOT EXISTS (SELECT 1 FROM report_files r WHERE r.media_id = m.id)
  AND NOT EXISTS (SELECT 1 FROM pending p WHERE strpos(p.action, m.id) > 0))`

/** What open Approvals will do: the CTE `pending` that `unusedMedia` reads. */
export const pendingActions = (sql: SqlClient.SqlClient) => sql`
  pending AS MATERIALIZED (
    SELECT a.action FROM bots b JOIN approvals a ON a.bot_id = b.id AND a.state = 'pending' WHERE a.action IS NOT NULL)`

/** In a transaction: of these files, those nothing uses any more lose their row and go to `media_trash`. */
export const trashUnusedMedia = Effect.fnUntraced(function* (mediaIds: ReadonlyArray<string>) {
  if (mediaIds.length === 0) return 0
  const sql = yield* SqlClient.SqlClient
  const t = yield* now
  // The lock waits for a message, story or preview that is taking the file right now; the delete then sees it.
  yield* sql`SELECT id FROM media WHERE id = ANY(${mediaIds}::text[]) ORDER BY id FOR UPDATE`
  const [gone] = yield* sql<{ n: number }>`
    WITH ${pendingActions(sql)}, unused AS (
      DELETE FROM media m WHERE m.id = ANY(${mediaIds}::text[]) AND ${unusedMedia(sql, t)}
      RETURNING m.storage_key
    ), trashed AS (
      INSERT INTO media_trash (storage_key) SELECT storage_key FROM unused ON CONFLICT DO NOTHING
    ) SELECT count(*)::int AS n FROM unused`
  return gone!.n
})

/**
 * In a transaction that deletes or empties the messages `which` picks (a condition on `messages m`), before it does:
 * takes their files off them, and trashes the files nothing else uses. The caller holds the lock on the conversation,
 * as a send does, unless it deletes for good what is already closed to everyone.
 */
export const dropMessageFiles = Effect.fnUntraced(function* (which: Statement.Fragment) {
  const sql = yield* SqlClient.SqlClient
  // Messages before files, the order every delete takes them in, so two of them can't wait for each other.
  yield* sql`
    SELECT m.id FROM messages m WHERE ${which} AND EXISTS (SELECT 1 FROM message_media x WHERE x.message_id = m.id)
    ORDER BY m.id FOR UPDATE`
  const files = yield* sql<{ mediaId: string }>`
    DELETE FROM message_media x USING messages m WHERE x.message_id = m.id AND ${which} RETURNING x.media_id`
  yield* trashUnusedMedia([...new Set(files.map((f) => f.mediaId))])
})

/** In a transaction that starts to use these files: those that are still there, and they stay until it ends. */
export const heldMedia = Effect.fnUntraced(function* (mediaIds: ReadonlyArray<string>) {
  if (mediaIds.length === 0) return new Set<string>()
  const sql = yield* SqlClient.SqlClient
  const held = yield* sql<{ id: string }>`
    SELECT id FROM media WHERE id = ANY(${mediaIds}::text[]) ORDER BY id FOR KEY SHARE`
  return new Set(held.map((r) => r.id))
})

/** The same, all or nothing: answers the first one that is gone, or null. */
export const holdMedia = (mediaIds: ReadonlyArray<string>) =>
  Effect.map(heldMedia(mediaIds), (held) => mediaIds.find((id) => !held.has(id)) ?? null)
