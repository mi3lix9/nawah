import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** A Bot chat's threads are never closed (ThreadService.setClosed refuses): reopen the ones closed before. */
export const openBotThreads = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    UPDATE messages m SET thread_closed_at = NULL, thread_closed_by = NULL
    FROM conversations c
    WHERE c.id = m.conversation_id AND c.kind = 'bot-chat' AND m.thread_closed_at IS NOT NULL`
})
