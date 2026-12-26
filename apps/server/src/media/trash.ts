import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { now } from "../util.ts"
import { REMOTE_TTL_MS } from "./MediaService.ts"

/** In a transaction: of these files, those nothing uses any more lose their row and go to `media_trash`. */
export const trashUnusedMedia = Effect.fnUntraced(function* (mediaIds: ReadonlyArray<string>) {
  if (mediaIds.length === 0) return
  const sql = yield* SqlClient.SqlClient
  const t = yield* now
  // The lock waits for a message, story or preview that is taking the file right now; the delete then sees it.
  yield* sql`SELECT id FROM media WHERE id = ANY(${mediaIds}::text[]) ORDER BY id FOR UPDATE`
  // A web image fetched within the day may be handed out again from the cache, so it stays.
  yield* sql`
    WITH unused AS (
      DELETE FROM media m WHERE m.id = ANY(${mediaIds}::text[])
        AND (m.fetched_at IS NULL OR m.fetched_at < ${t - REMOTE_TTL_MS})
        AND NOT EXISTS (SELECT 1 FROM message_media x WHERE x.media_id = m.id)
        AND NOT EXISTS (SELECT 1 FROM stories s WHERE s.media_id = m.id)
        AND NOT EXISTS (SELECT 1 FROM link_previews lp WHERE lp.image_media_id = m.id)
        AND NOT EXISTS (SELECT 1 FROM stickers k WHERE k.media_id = m.id)
        AND NOT EXISTS (SELECT 1 FROM stickers k WHERE k.sound_media_id = m.id)
      RETURNING m.storage_key
    ) INSERT INTO media_trash (storage_key) SELECT storage_key FROM unused ON CONFLICT DO NOTHING`
})
