import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** The MCP endpoint finds a Bot by the T3 thread its agent runs in, on every tool call. */
export const botTurnsT3Thread = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`CREATE INDEX bot_turns_t3_thread ON bot_turns (t3_thread_id, started_at DESC) WHERE t3_thread_id IS NOT NULL`
})
