import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Delivered marks next to the read marks, and a log of every time a mark moved forward: a member got
 * message S at the first `delivered` row with seq >= S (same for `read`).
 */
export const receipts = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE participants ADD COLUMN last_delivered_seq integer NOT NULL DEFAULT 0`
  yield* sql`UPDATE participants SET last_delivered_seq = last_read_seq`
  yield* sql`
    CREATE TABLE receipt_log (
      conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
      member_id text NOT NULL,
      kind text NOT NULL CHECK (kind IN ('delivered', 'read')),
      seq integer NOT NULL,
      at double precision NOT NULL
    )`
  // The lookup: the earliest row of one member and kind that reaches a seq.
  yield* sql`CREATE INDEX receipt_log_lookup ON receipt_log (conversation_id, member_id, kind, seq) INCLUDE (at)`
  // What was read before this migration has no known time: the migration's.
  yield* sql`
    INSERT INTO receipt_log (conversation_id, member_id, kind, seq, at)
    SELECT conversation_id, member_id, k.kind, last_read_seq, extract(epoch FROM now()) * 1000
    FROM participants CROSS JOIN (VALUES ('delivered'), ('read')) AS k (kind) WHERE last_read_seq > 0`
})
