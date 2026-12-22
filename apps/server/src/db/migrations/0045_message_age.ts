import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * What `MessagePruner` needs (specs/server-owner/SPEC.md §7).
 * - `messages_age`: main-flow messages by the age of their newest reply (or their own), so an hourly round reads only
 *   what is due. The expression must stay the one the pruner orders by.
 * - `message_pins_message`, `saved_posts_message`, `email_outbox_message`: a deleted message takes these rows with it;
 *   without an index each deleted message scans the whole table.
 * - `media_trash`: stored files whose `media` row is gone, until the store confirms the delete.
 */
export const messageAge = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE INDEX messages_age ON messages ((GREATEST(created_at, last_reply_at)), id) WHERE thread_root_id IS NULL`
  yield* sql`CREATE INDEX message_pins_message ON message_pins (message_id)`
  yield* sql`CREATE INDEX saved_posts_message ON saved_posts (message_id)`
  yield* sql`CREATE INDEX email_outbox_message ON email_outbox (message_id)`
  yield* sql`CREATE TABLE media_trash (storage_key text PRIMARY KEY)`
})
