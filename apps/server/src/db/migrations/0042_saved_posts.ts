import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Saved channel posts: what each person saved to read later. A row outlives losing access to the channel (the reads
 * filter it out, so rejoining brings it back) and goes with the message or the account.
 */
export const savedPosts = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE saved_posts (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      message_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      saved_at double precision NOT NULL,
      PRIMARY KEY (person_id, message_id)
    )`
  yield* sql`CREATE INDEX saved_posts_recent ON saved_posts (person_id, saved_at, message_id)`
})
