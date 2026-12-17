import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** A message can quote one message of its own flow; the quote goes blank, not dangling, if the row is ever removed. */
export const replyTo = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE messages ADD COLUMN reply_to_id text REFERENCES messages (id) ON DELETE SET NULL`
  // An edit or delete republishes the replies that quote the message.
  yield* sql`CREATE INDEX messages_reply_to ON messages (reply_to_id) WHERE reply_to_id IS NOT NULL`
})
