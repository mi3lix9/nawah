-- A production-shaped seed for the read-receipt queries (delivered/read marks, receipt_log).
--
--   docker run -d --name nawah-seed -e POSTGRES_USER=nawah -e POSTGRES_PASSWORD=nawah -e POSTGRES_DB=nawah \
--     -p 5544:5432 postgres:17-alpine
--   bun apps/server/scripts/migrate.ts postgres://nawah:nawah@localhost:5544/nawah
--   psql postgres://nawah:nawah@localhost:5544/nawah -f apps/server/scripts/receipts-seed.sql
--   psql postgres://nawah:nawah@localhost:5544/nawah -f apps/server/scripts/receipts-explain.sql
--
-- Shape (about 15 million receipt_log rows, a few GB, a few minutes):
--   c_big  a room of 500 members with 200,000 messages. Delivered marks every 50 seqs, read every 200.
--   c_hot  a room of 500 members with 20,000 messages, one delivered row per message per member (live
--          markDelivered), read every 4 seqs: the fan-out worst case for messages.receipts.
--   c_room_1..300  small rooms (100 messages, 60 members); p_1 is behind in all of them (markAllDelivered).
-- Log times run over the last 4 days, rising with seq as they do in production, so half the rows are
-- older than the 48 h the log keeps and the pruning delete has real work.
\timing on
\set ON_ERROR_STOP on
SELECT (extract(epoch FROM now()) * 1000)::float8 AS now_ms \gset
\set span 345600000

INSERT INTO accounts SELECT 'p_' || i, 'person', 'user' || i, 'User ' || i, null FROM generate_series(1, 600) i;
INSERT INTO conversations (id, kind, last_seq, last_main_seq, created_at)
  VALUES ('c_big', 'room', 200000, 200000, 0), ('c_hot', 'room', 20000, 20000, 0);
INSERT INTO participants (conversation_id, member_id, last_read_seq, last_delivered_seq)
  SELECT c, 'p_' || i, 200000, 200000 FROM generate_series(1, 500) i, (VALUES ('c_big'), ('c_hot')) v (c);
UPDATE participants SET last_read_seq = 20000, last_delivered_seq = 20000 WHERE conversation_id = 'c_hot';
INSERT INTO messages (id, conversation_id, seq, author_id, kind, body, created_at)
  SELECT 'm_big_' || s, 'c_big', s, 'p_' || (1 + s % 50), 'text', 'hello ' || s, s FROM generate_series(1, 200000) s;
INSERT INTO messages (id, conversation_id, seq, author_id, kind, body, created_at)
  SELECT 'm_hot_' || s, 'c_hot', s, 'p_' || (1 + s % 50), 'text', 'hello ' || s, s FROM generate_series(1, 20000) s;

INSERT INTO receipt_log
  SELECT 'c_big', 'p_' || m, 'delivered', s, :now_ms - :span + s / 200000.0 * :span + m
  FROM generate_series(1, 500) m, generate_series(50, 200000, 50) s;
INSERT INTO receipt_log
  SELECT 'c_big', 'p_' || m, 'read', s, :now_ms - :span + s / 200000.0 * :span + m
  FROM generate_series(1, 500) m, generate_series(200, 200000, 200) s;
INSERT INTO receipt_log
  SELECT 'c_hot', 'p_' || m, 'delivered', s, :now_ms - :span + s / 20000.0 * :span + m
  FROM generate_series(1, 500) m, generate_series(1, 20000) s;
INSERT INTO receipt_log
  SELECT 'c_hot', 'p_' || m, 'read', s, :now_ms - :span + s / 20000.0 * :span + m
  FROM generate_series(1, 500) m, generate_series(4, 20000, 4) s;

INSERT INTO conversations (id, kind, last_seq, last_main_seq, created_at)
  SELECT 'c_room_' || r, 'room', 100, 100, 0 FROM generate_series(1, 300) r;
INSERT INTO participants (conversation_id, member_id, last_read_seq, last_delivered_seq)
  SELECT 'c_room_' || r, 'p_' || i, CASE WHEN i = 1 THEN 0 ELSE 100 END, CASE WHEN i = 1 THEN 0 ELSE 100 END
  FROM generate_series(1, 300) r, generate_series(1, 60) i;
INSERT INTO messages (id, conversation_id, seq, author_id, kind, body, created_at)
  SELECT 'm_room_' || r || '_' || s, 'c_room_' || r, s, 'p_' || (2 + s % 50), 'text', 'hi', s
  FROM generate_series(1, 300) r, generate_series(1, 100) s;

VACUUM ANALYZE;
SELECT relname, pg_size_pretty(pg_total_relation_size(oid)) AS size
  FROM pg_class WHERE relname IN ('receipt_log', 'receipt_log_lookup', 'receipt_log_at', 'messages', 'participants');
SELECT count(*) AS receipt_log_rows FROM receipt_log;
