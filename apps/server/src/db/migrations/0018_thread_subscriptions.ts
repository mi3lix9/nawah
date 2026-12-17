import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Who follows a thread (Discord-style): the root's author when the thread starts, everyone who replies in it,
 * and every person @mentioned in a reply. A member can follow or stop following by hand. Only followed threads
 * show in the rooms sidebar and count as unread.
 * - `conversation_id` is copied from the root so the sidebar's "my threads in this Room" is one index range.
 * - Backfill: the same rule over the threads that exist, for members still in the conversation.
 */
export const threadSubscriptions = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE thread_subscriptions (
      root_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      member_id text NOT NULL,
      conversation_id text NOT NULL,
      PRIMARY KEY (root_id, member_id)
    )`
  yield* sql`CREATE INDEX thread_subscriptions_member ON thread_subscriptions (member_id, conversation_id)`
  yield* sql`
    INSERT INTO thread_subscriptions (root_id, member_id, conversation_id)
    SELECT DISTINCT x.root_id, x.member_id, x.conversation_id FROM (
      SELECT r.id AS root_id, r.author_id AS member_id, r.conversation_id
      FROM messages r WHERE r.thread_root_id IS NULL AND r.last_reply_at IS NOT NULL
      UNION
      SELECT c.thread_root_id, c.author_id, c.conversation_id FROM messages c WHERE c.thread_root_id IS NOT NULL
      UNION
      SELECT c.thread_root_id, mn->>'memberId', c.conversation_id
      FROM messages c, jsonb_array_elements(c.mentions) mn WHERE c.thread_root_id IS NOT NULL
    ) x
    JOIN participants p ON p.conversation_id = x.conversation_id AND p.member_id = x.member_id
    WHERE x.member_id LIKE 'p\\_%'`
})
