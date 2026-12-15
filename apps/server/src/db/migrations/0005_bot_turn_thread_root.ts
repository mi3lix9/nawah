import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** A Bot answers in a thread: the turn remembers which one. Rows from before it stay null (the trigger tells). */
export const botTurnThreadRoot = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE bot_turns ADD COLUMN thread_root_id text`
  yield* sql`CREATE INDEX bot_turns_thread ON bot_turns (bot_id, conversation_id, thread_root_id)`
})
