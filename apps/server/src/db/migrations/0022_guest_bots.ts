import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** Guest mode: who may summon a Bot that isn't in a conversation, and which turns ran that way. */
export const guestBots = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE bots ADD COLUMN guest_access text NOT NULL DEFAULT 'off' CHECK (guest_access IN ('off', 'groups', 'everyone'))`
  yield* sql`ALTER TABLE bot_turns ADD COLUMN guest boolean NOT NULL DEFAULT false`
  // `ConversationMembers.guests`: the guest turns of one conversation.
  yield* sql`CREATE INDEX bot_turns_guest ON bot_turns (conversation_id) WHERE guest`
})
