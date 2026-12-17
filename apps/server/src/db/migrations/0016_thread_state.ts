import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Threads can be closed, listed per conversation and read per member.
 * - `last_reply_seq`: the newest reply's seq, for "unread for me".
 * - `thread_closed_at` / `thread_closed_by`: a closed thread is hidden from the sidebar until reopened.
 * - `thread_reads`: how far a member read one thread; without a row, every reply is unread (a reply of mine writes one).
 *   Backfill, so old threads don't turn unread for everyone: a member's mark is the thread's `last_reply_seq` when their
 *   conversation read mark already passed it (they have seen it), else their own newest reply in it (0: no row, unread).
 * - `messages_threads_open` / `_closed`: a conversation's open (or closed) threads, newest reply first, one index
 *   range scan that stops at the page size. Two partial indexes: an expression on "closed" isn't matched once the
 *   planner rewrites `= false` to `IS NULL`.
 */
export const threadState = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    ALTER TABLE messages ADD COLUMN last_reply_seq integer,
      ADD COLUMN thread_closed_at double precision, ADD COLUMN thread_closed_by text`
  yield* sql`
    UPDATE messages r SET last_reply_seq = (SELECT max(c.seq) FROM messages c WHERE c.thread_root_id = r.id)
    WHERE r.thread_root_id IS NULL AND r.last_reply_at IS NOT NULL`
  yield* sql`
    CREATE TABLE thread_reads (
      root_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      member_id text NOT NULL,
      read_seq integer NOT NULL,
      PRIMARY KEY (root_id, member_id)
    )`
  yield* sql`
    INSERT INTO thread_reads (root_id, member_id, read_seq)
    SELECT root_id, member_id, read_seq FROM (
      SELECT r.id AS root_id, p.member_id,
        GREATEST(
          CASE WHEN p.last_read_seq >= r.last_reply_seq THEN r.last_reply_seq ELSE 0 END,
          COALESCE((SELECT max(c.seq) FROM messages c WHERE c.thread_root_id = r.id AND c.author_id = p.member_id), 0)
        ) AS read_seq
      FROM messages r JOIN participants p ON p.conversation_id = r.conversation_id
      WHERE r.last_reply_seq IS NOT NULL) x
    WHERE read_seq > 0`
  yield* sql`
    CREATE INDEX messages_threads_open ON messages (conversation_id, last_reply_at DESC, id DESC)
    WHERE thread_root_id IS NULL AND last_reply_at IS NOT NULL AND thread_closed_at IS NULL`
  yield* sql`
    CREATE INDEX messages_threads_closed ON messages (conversation_id, last_reply_at DESC, id DESC)
    WHERE thread_root_id IS NULL AND last_reply_at IS NOT NULL AND thread_closed_at IS NOT NULL`
  // Deleting a thread drops its replies' Inbox items; edits and deletes rewrite them by message too.
  yield* sql`CREATE INDEX inbox_items_message ON inbox_items (message_id) WHERE message_id IS NOT NULL`
})
