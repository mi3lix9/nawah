-- EXPLAIN (ANALYZE, BUFFERS) for the read-receipt queries on the seed from receipts-seed.sql. Run it twice and
-- read the second run (warm cache). Each "OLD" statement is what the code did before, "NEW" what it does now.
\set ON_ERROR_STOP on
\pset pager off
SELECT (extract(epoch FROM now()) * 1000)::float8 AS now_ms \gset
\set x 'EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)'

\echo '== 1. messages.receipts: an old message (seq 1) in the 500-member, 20,000-message room c_hot =='
\echo '-- OLD: min(at) over every log row with seq >= S (as on the branch before migration 0013: without receipt_log_at,'
\echo '-- which the planner would otherwise pick for min(at) and make slower still)'
BEGIN;
DROP INDEX receipt_log_at;
:x SELECT p.member_id,
  (SELECT min(l.at) FROM receipt_log l WHERE l.conversation_id = p.conversation_id AND l.member_id = p.member_id AND l.kind = 'delivered' AND l.seq >= 1) AS delivered_at,
  (SELECT min(l.at) FROM receipt_log l WHERE l.conversation_id = p.conversation_id AND l.member_id = p.member_id AND l.kind = 'read' AND l.seq >= 1) AS read_at
FROM participants p WHERE p.conversation_id = 'c_hot' AND p.member_id <> 'p_1' ORDER BY p.member_id LIMIT 500;
ROLLBACK;
\echo '-- NEW: the first row that reaches the seq (ORDER BY seq LIMIT 1); state comes from participants'
:x SELECT p.member_id, p.last_read_seq, p.last_delivered_seq,
  (SELECT l.at FROM receipt_log l WHERE l.conversation_id = p.conversation_id AND l.member_id = p.member_id AND l.kind = 'delivered' AND l.seq >= 1 ORDER BY l.seq LIMIT 1) AS delivered_at,
  (SELECT l.at FROM receipt_log l WHERE l.conversation_id = p.conversation_id AND l.member_id = p.member_id AND l.kind = 'read' AND l.seq >= 1 ORDER BY l.seq LIMIT 1) AS read_at
FROM participants p WHERE p.conversation_id = 'c_hot' AND p.member_id <> 'p_1' ORDER BY p.member_id LIMIT 500;

\echo '== 1b. the same in c_hot for a message in the middle (seq 10000), and in c_big (seq 1) =='
:x SELECT p.member_id, p.last_read_seq, p.last_delivered_seq,
  (SELECT l.at FROM receipt_log l WHERE l.conversation_id = p.conversation_id AND l.member_id = p.member_id AND l.kind = 'delivered' AND l.seq >= 10000 ORDER BY l.seq LIMIT 1) AS delivered_at,
  (SELECT l.at FROM receipt_log l WHERE l.conversation_id = p.conversation_id AND l.member_id = p.member_id AND l.kind = 'read' AND l.seq >= 10000 ORDER BY l.seq LIMIT 1) AS read_at
FROM participants p WHERE p.conversation_id = 'c_hot' AND p.member_id <> 'p_1' ORDER BY p.member_id LIMIT 500;
:x SELECT p.member_id, p.last_read_seq, p.last_delivered_seq,
  (SELECT l.at FROM receipt_log l WHERE l.conversation_id = p.conversation_id AND l.member_id = p.member_id AND l.kind = 'delivered' AND l.seq >= 1 ORDER BY l.seq LIMIT 1) AS delivered_at,
  (SELECT l.at FROM receipt_log l WHERE l.conversation_id = p.conversation_id AND l.member_id = p.member_id AND l.kind = 'read' AND l.seq >= 1 ORDER BY l.seq LIMIT 1) AS read_at
FROM participants p WHERE p.conversation_id = 'c_big' AND p.member_id <> 'p_1' ORDER BY p.member_id LIMIT 500;

\echo '== 2. authors to tell when a first mark moves from 0 to the end of the 200,000-message room c_big =='
\echo '-- OLD: the whole covered range'
:x SELECT DISTINCT author_id FROM messages WHERE conversation_id = 'c_big' AND seq > 0 AND seq <= 200000
  AND (thread_root_id IS NULL OR also_sent_to_room) AND author_id LIKE 'p\_%' AND author_id <> 'p_7';
\echo '-- NEW: the newest 1000 of it (GREATEST(from, to - 1000))'
:x SELECT DISTINCT author_id FROM messages WHERE conversation_id = 'c_big' AND seq > GREATEST(0, 200000 - 1000) AND seq <= 200000
  AND (thread_root_id IS NULL OR also_sent_to_room) AND author_id LIKE 'p\_%' AND author_id <> 'p_7';

\echo '== 3. conversations.markAllDelivered for p_1, behind in 300 rooms (one statement; rolled back) =='
BEGIN;
:x WITH behind AS (
    SELECT p.conversation_id, p.last_delivered_seq AS from_seq, c.last_seq AS to_seq
    FROM participants p JOIN conversations c ON c.id = p.conversation_id
    WHERE p.member_id = 'p_1' AND p.last_delivered_seq < c.last_seq FOR UPDATE OF p
  ), moved AS (
    UPDATE participants p SET last_delivered_seq = b.to_seq FROM behind b
    WHERE p.conversation_id = b.conversation_id AND p.member_id = 'p_1'
    RETURNING p.conversation_id, b.from_seq, b.to_seq, p.last_read_seq AS read_seq
  ), logged AS (
    INSERT INTO receipt_log (conversation_id, member_id, kind, seq, at)
    SELECT conversation_id, 'p_1', 'delivered', to_seq, :now_ms FROM moved
  )
  SELECT conversation_id, from_seq, to_seq, read_seq FROM moved;
ROLLBACK;

\echo '== 4. the prune: one batch of 10,000 of the rows older than 48 h (rolled back) =='
\echo '-- NEW: with receipt_log_at'
BEGIN;
:x WITH gone AS (
    DELETE FROM receipt_log WHERE ctid IN (SELECT ctid FROM receipt_log WHERE at < :now_ms - 172800000 LIMIT 10000) RETURNING 1
  ) SELECT count(*)::int AS n FROM gone;
ROLLBACK;
\echo '-- without the index (dropped inside the transaction, for comparison)'
BEGIN;
DROP INDEX receipt_log_at;
:x WITH gone AS (
    DELETE FROM receipt_log WHERE ctid IN (SELECT ctid FROM receipt_log WHERE at < :now_ms - 172800000 LIMIT 10000) RETURNING 1
  ) SELECT count(*)::int AS n FROM gone;
ROLLBACK;
\echo '-- the last round of every hourly run: nothing (or less than a batch) is left, so the select must prove it'
BEGIN;
:x SELECT ctid FROM receipt_log WHERE at < :now_ms - 518400000 LIMIT 10000;
DROP INDEX receipt_log_at;
:x SELECT ctid FROM receipt_log WHERE at < :now_ms - 518400000 LIMIT 10000;
ROLLBACK;
