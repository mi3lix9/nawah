import { Effect } from "effect"
import { SqlClient } from "effect/sql"

const MANAGE_MESSAGES = 1 << 12
const PIN_MESSAGES = 1 << 20

/**
 * Pinned messages (SPEC decision 15). A pin belongs to a flow: `thread_root_id` null is the conversation's main flow.
 * `member_id` null is a pin for everyone; set, it is that member's own "for me only" pin (1:1 Chats). A message is
 * hard-deleted only with its thread (cascade); a soft delete drops its pins in the service.
 *
 * `PinMessages` was split off `ManageMessages` (as Discord did): every role and overwrite that allows the one now
 * allows the other, so admins keep the right. Inbox items get the kind "pin" ("Notify members").
 */
export const messagePins = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE message_pins (
      message_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
      thread_root_id text,
      member_id text,
      pinned_by text NOT NULL,
      pinned_at double precision NOT NULL
    )`
  yield* sql`CREATE UNIQUE INDEX message_pins_shared ON message_pins (message_id) WHERE member_id IS NULL`
  yield* sql`CREATE UNIQUE INDEX message_pins_personal ON message_pins (message_id, member_id) WHERE member_id IS NOT NULL`
  yield* sql`ALTER TABLE inbox_items DROP CONSTRAINT inbox_items_kind_check`
  yield* sql`ALTER TABLE inbox_items ADD CONSTRAINT inbox_items_kind_check CHECK (kind IN ('mention', 'reply', 'approval', 'invite', 'bot-request', 'pin'))`
  yield* sql`CREATE INDEX message_pins_flow ON message_pins (conversation_id, thread_root_id, pinned_at DESC)`
  yield* sql`
    UPDATE group_roles SET permissions = permissions | ${PIN_MESSAGES}::bigint
    WHERE permissions & ${MANAGE_MESSAGES}::bigint <> 0`
  yield* sql`
    UPDATE group_overwrites SET allow = allow | ${PIN_MESSAGES}::bigint
    WHERE allow & ${MANAGE_MESSAGES}::bigint <> 0`
})
