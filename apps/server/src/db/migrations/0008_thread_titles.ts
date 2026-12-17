import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** A thread root's name, and who set it: a member's name wins over T3 Code's generated one. */
export const threadTitles = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE messages ADD COLUMN thread_title text, ADD COLUMN thread_title_by text CHECK (thread_title_by IN ('member', 't3'))`
})
