import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * A Bot's chat mode (SPEC §8.2): "threads" (each new message is a thread and a T3 thread, as every Bot ran
 * before, so existing Bots keep it) or "single" (one conversation in the main flow, one T3 thread per bot-chat
 * until "New conversation"). The bot-chat keeps that T3 thread; a turn remembers it ran in the main flow, so a
 * restart doesn't move it into a thread.
 */
export const botChatMode = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE bots ADD COLUMN chat_mode text NOT NULL DEFAULT 'threads' CHECK (chat_mode IN ('threads', 'single'))`
  yield* sql`ALTER TABLE conversations ADD COLUMN bot_t3_thread_id text`
  yield* sql`ALTER TABLE bot_turns ADD COLUMN in_flow boolean NOT NULL DEFAULT false`
})
