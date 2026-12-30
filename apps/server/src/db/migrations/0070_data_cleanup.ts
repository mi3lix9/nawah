import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export const dropDeletedMessageFiles = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`DELETE FROM message_media x USING messages m WHERE m.id = x.message_id AND m.deleted_at IS NOT NULL`
})

/**
 * Deleted means deleted (specs/data-cleanup/SPEC.md).
 * - `media_age`: `MediaSweeper` walks the files by age, and in most rounds reads only the newest of them.
 * - `message_media` of deleted messages goes: deleting a message left it, and with it the file. The sweep takes those now.
 * - `messages.story_id` loses its foreign key: a Story is now erased for good, and the messages that quote it still say
 *   that there was one.
 */
export const dataCleanup = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* dropDeletedMessageFiles
  yield* sql`CREATE INDEX media_age ON media (created_at, id)`
  yield* sql`ALTER TABLE messages DROP CONSTRAINT messages_story_id_fkey`
})
