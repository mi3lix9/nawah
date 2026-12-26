import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * - `chat_requests`: a Chat its other person hasn't accepted; accepting deletes the row, so every Chat from before this
 *   is accepted. `sent_at`: the one message `from_id` may send. `deleted_at`: `to_id` deleted it (or the message was
 *   taken back): off their list, still a request for `from_id`.
 * - `dnd_until`: when Do not disturb ends by itself.
 */
export const chatRequests = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE chat_requests (
      conversation_id text PRIMARY KEY REFERENCES conversations (id) ON DELETE CASCADE,
      from_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      to_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      created_at double precision NOT NULL,
      sent_at double precision,
      deleted_at double precision
    )`
  // Presence asks for a pair.
  yield* sql`CREATE INDEX chat_requests_pair ON chat_requests (from_id, to_id)`
  yield* sql`CREATE INDEX chat_requests_to ON chat_requests (to_id)`
  yield* sql`ALTER TABLE person_status ADD COLUMN dnd_until double precision`
  yield* sql`ALTER TABLE person_rules ADD COLUMN manual_dnd_until double precision`
})
