import { GROUP_EVENT_REF } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { REQUEST_TTL_MS } from "../bots/BotRequests.ts"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { everyHour } from "../conversations/ReceiptPruner.ts"
import { lockStoredFile, REMOTE_TTL_MS, urlHashOf } from "../media/MediaService.ts"
import { MediaStore } from "../media/MediaStore.ts"
import { now } from "../util.ts"

const DAY_MS = 24 * 60 * 60_000
const BATCH = 500
const OPEN_TURN = ["queued", "starting", "running", "awaiting-approval"]

interface Cursor {
  readonly age: number
  readonly id: string
}

/** In a transaction: of these files, those nothing uses any more lose their row and go to `media_trash`. */
export const trashUnusedMedia = Effect.fnUntraced(function* (mediaIds: ReadonlyArray<string>) {
  if (mediaIds.length === 0) return
  const sql = yield* SqlClient.SqlClient
  const t = yield* now
  // The lock waits for a message, story or preview that is taking the file right now; the delete then sees it.
  yield* sql`SELECT id FROM media WHERE id = ANY(${mediaIds}::text[]) ORDER BY id FOR UPDATE`
  // A web image fetched within the day may be handed out again from the cache, so it stays.
  yield* sql`
    WITH unused AS (
      DELETE FROM media m WHERE m.id = ANY(${mediaIds}::text[])
        AND (m.fetched_at IS NULL OR m.fetched_at < ${t - REMOTE_TTL_MS})
        AND NOT EXISTS (SELECT 1 FROM message_media x WHERE x.media_id = m.id)
        AND NOT EXISTS (SELECT 1 FROM stories s WHERE s.media_id = m.id)
        AND NOT EXISTS (SELECT 1 FROM link_previews lp WHERE lp.image_media_id = m.id)
        AND NOT EXISTS (SELECT 1 FROM stickers k WHERE k.media_id = m.id)
        AND NOT EXISTS (SELECT 1 FROM stickers k WHERE k.sound_media_id = m.id)
      RETURNING m.storage_key
    ) INSERT INTO media_trash (storage_key) SELECT storage_key FROM unused ON CONFLICT DO NOTHING`
})

/**
 * One transaction: the next main-flow messages after `after` (oldest first) whose newest reply, or they themselves,
 * are older than `cutoff`, deleted with their threads. Returns how many went and where to go on; null at the end.
 * At most `batch` messages, except that a thread is never split.
 */
const pruneBatch = Effect.fnUntraced(function* (cutoff: number, after: Cursor, batch: number) {
  const sql = yield* SqlClient.SqlClient
  const due = yield* sql<Cursor & { size: number; conversationId: string }>`
    SELECT id, conversation_id, GREATEST(created_at, last_reply_at) AS age, reply_count + 1 AS size FROM messages
    WHERE thread_root_id IS NULL AND GREATEST(created_at, last_reply_at) < ${cutoff}
      AND (GREATEST(created_at, last_reply_at), id) > (${after.age}::float8, ${after.id}::text)
    ORDER BY GREATEST(created_at, last_reply_at), id LIMIT ${batch}`
  if (due.length === 0) return null
  let size = 0
  const taken = due.filter((r, i) => (size += r.size) <= batch || i === 0)
  const next: Cursor = taken.at(-1)!
  const roots = taken.map((r) => r.id)

  // Conversations first, as a send does: no reply or quote lands until the commit, and the two can't deadlock.
  yield* sql`
    SELECT id FROM conversations WHERE id = ANY(${[...new Set(taken.map((r) => r.conversationId))]}::text[])
    ORDER BY id FOR UPDATE`
  const family = yield* sql<{ id: string; rootId: string; conversationId: string }>`
    SELECT id, COALESCE(thread_root_id, id) AS root_id, conversation_id FROM messages
    WHERE id = ANY(${roots}::text[]) OR thread_root_id = ANY(${roots}::text[]) ORDER BY id FOR UPDATE`
  // Read again now that the rows are locked. A thread stays whole when any of its messages is newer (a notice in a
  // thread doesn't move `last_reply_at`), still streaming, or part of a Bot turn, Approval, request or run not over yet.
  const t = yield* now
  const busy = new Set(
    (yield* sql<{ rootId: string }>`
      WITH pending AS MATERIALIZED (
        SELECT a.id, a.turn_id, a.t3_request_id FROM bots b JOIN approvals a ON a.bot_id = b.id AND a.state = 'pending'
      ), turns AS MATERIALIZED (
        SELECT t.* FROM bots b JOIN bot_turns t ON t.bot_id = b.id AND t.state IN ${sql.in(OPEN_TURN)}
        UNION
        SELECT t.* FROM pending p JOIN bot_turns t ON t.id = p.turn_id
      ), requests AS MATERIALIZED (
        SELECT id, trigger_message_id FROM bot_requests WHERE state = 'open' AND created_at >= ${t - REQUEST_TTL_MS}
      ), used AS MATERIALIZED (
        SELECT trigger_message_id AS id FROM turns
        UNION ALL SELECT reply_message_id FROM turns
        UNION ALL SELECT thread_root_id FROM turns
        UNION ALL SELECT ar.place_thread_root_id FROM turns t JOIN automation_runs ar ON ar.id = t.automation_run_id
        UNION ALL SELECT place_thread_root_id FROM automation_runs WHERE outcome = 'queued' AND turn_id IS NULL
        -- An Approval to send outside names the message it holds.
        UNION ALL SELECT t3_request_id FROM pending
        UNION ALL SELECT trigger_message_id FROM requests
      )
      SELECT DISTINCT COALESCE(m.thread_root_id, m.id) AS root_id FROM messages m
      WHERE m.id = ANY(${family.map((m) => m.id)}::text[]) AND (
        m.created_at >= ${cutoff} OR m.streaming
        OR m.id IN (SELECT id FROM used WHERE id IS NOT NULL)
        OR m.bot_turn_id IN (SELECT id FROM turns)
        OR (m.kind = 'approval' AND m.ref IN (SELECT id FROM pending))
        OR (m.kind = 'bot-request' AND m.ref IN (SELECT id FROM requests))
        OR EXISTS (SELECT 1 FROM team_runs tr WHERE tr.conversation_id = m.conversation_id
                     AND tr.root_message_id = m.id AND tr.state = 'running'))`).map((r) => r.rootId),
  )
  const doomed = family.filter((m) => !busy.has(m.rootId))
  if (doomed.length === 0) return { deleted: 0, next }
  const ids = doomed.map((m) => m.id)
  const conversationIds = [...new Set(doomed.map((m) => m.conversationId))]

  const media = yield* sql<{ mediaId: string }>`
    SELECT DISTINCT media_id FROM message_media WHERE message_id = ANY(${ids}::text[])`
  const quoted = (yield* sql<{ id: string }>`
    SELECT DISTINCT reply_to_id AS id FROM messages
    WHERE reply_to_id = ANY(${ids}::text[]) AND id <> ALL(${ids}::text[]) AND deleted_at IS NULL`).map((r) => r.id)

  // No foreign key takes these along.
  const cards = (yield* sql<{ ref: string }>`
    SELECT ref FROM messages
    WHERE id = ANY(${ids}::text[]) AND kind IN ('approval', 'bot-request') AND ref IS NOT NULL`).map((r) => r.ref)
  if (cards.length > 0) {
    yield* sql`DELETE FROM inbox_items WHERE approval_id = ANY(${cards}::text[]) OR request_id = ANY(${cards}::text[])`
    yield* sql`DELETE FROM approvals WHERE id = ANY(${cards}::text[])`
  }
  yield* sql`DELETE FROM inbox_items WHERE message_id = ANY(${ids}::text[])`
  yield* sql`DELETE FROM email_outbox WHERE message_id = ANY(${ids}::text[])`
  yield* sql`UPDATE automation_runs SET message_id = NULL WHERE message_id = ANY(${ids}::text[])`
  yield* sql`
    WITH gone AS (
      DELETE FROM team_runs
      WHERE conversation_id = ANY(${conversationIds}::text[]) AND root_message_id = ANY(${ids}::text[]) RETURNING id
    ) UPDATE bot_turns SET team_run_id = NULL WHERE team_run_id IN (SELECT id FROM gone)`

  // A message a kept one quotes leaves an empty deleted row, as when its author deletes it, so the quote still reads
  // "deleted message". Clients hide such a row. It goes in the first round after its last quote went.
  if (quoted.length > 0) {
    for (const [table, column] of CHILDREN)
      yield* sql`DELETE FROM ${sql(table)} WHERE ${sql(column)} = ANY(${quoted}::text[])`
    yield* sql`
      UPDATE messages SET deleted_at = COALESCE(deleted_at, ${t}), body = '', content = NULL, page_images = NULL,
        poll_closed_at = NULL, mentions = '[]'::jsonb, stickers = '[]'::jsonb, ref = NULL, link_url = NULL, automation = NULL,
        story_id = NULL, story_reaction = NULL, forwarded_from = NULL, forwarded_name = NULL,
        reply_to_id = NULL, thread_root_id = NULL, also_sent_to_room = false, reply_count = 0, last_reply_at = NULL,
        last_reply_seq = NULL, thread_title = NULL, thread_title_by = NULL, thread_closed_at = NULL,
        thread_closed_by = NULL, thread_owner = NULL, tags = '{}'
      WHERE id = ANY(${quoted}::text[])
        AND (deleted_at IS NULL OR reply_to_id IS NOT NULL OR thread_root_id IS NOT NULL OR last_reply_at IS NOT NULL)`
  }
  const kept = new Set(quoted)
  const gone = ids.filter((id) => !kept.has(id))
  yield* sql`DELETE FROM messages WHERE id = ANY(${gone}::text[])`

  // Whoever has nothing unread left to open is caught up; else the chat would stay unread with nothing to read.
  yield* sql`
    UPDATE participants p SET last_read_seq = c.last_main_seq,
      last_delivered_seq = GREATEST(p.last_delivered_seq, c.last_main_seq)
    FROM conversations c
    WHERE c.id = p.conversation_id AND c.id = ANY(${conversationIds}::text[]) AND p.last_read_seq < c.last_main_seq
      AND NOT EXISTS (
        SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.seq > p.last_read_seq
          AND (m.thread_root_id IS NULL OR m.also_sent_to_room) AND (m.deleted_at IS NULL OR m.reply_count > 0)
          AND NOT (m.kind = 'system' AND m.ref IS NOT DISTINCT FROM ${GROUP_EVENT_REF}))`

  yield* trashUnusedMedia(media.map((m) => m.mediaId))
  return { deleted: gone.length, next }
})

/** Every table that hangs off a message by foreign key, for the row that stays (a deleted row cascades to them). */
const CHILDREN = [
  ["reactions", "message_id"],
  ["message_media", "message_id"],
  ["poll_votes", "message_id"],
  ["todo_marks", "message_id"],
  ["message_pins", "message_id"],
  ["saved_posts", "message_id"],
  ["outside_deliveries", "message_id"],
  ["thread_reads", "root_id"],
  ["thread_subscriptions", "root_id"],
  ["outside_threads", "root_message_id"],
] as const

/** Deletes the stored files of `media_trash`. One that fails is logged and stays listed for the next round. */
export const emptyTrash = Effect.fn("emptyTrash")(function* () {
  const sql = yield* SqlClient.SqlClient
  const store = yield* MediaStore
  let after = ""
  for (;;) {
    const keys = yield* sql<{ key: string }>`
      SELECT storage_key AS key FROM media_trash WHERE storage_key > ${after} ORDER BY storage_key LIMIT ${BATCH}`
    if (keys.length === 0) return
    for (const { key } of keys)
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* lockStoredFile(sql, key)
            // A web image is stored under its URL: fetched again since, the file is in use again.
            const back = yield* sql`SELECT 1 FROM media WHERE source_url_hash = ${urlHashOf(key)}`
            if (back.length === 0) yield* store.delete(key)
            yield* sql`DELETE FROM media_trash WHERE storage_key = ${key}`
          }),
        )
        .pipe(Effect.catchCause((cause) => Effect.logWarning(`deleting stored file ${key} failed`, cause)))
    after = keys.at(-1)!.key
  }
})

/**
 * Deletes, for good, every message older than `days` days, a thread only as a whole, and the files nothing else uses.
 * `days` null keeps everything and runs no query. Returns how many messages went.
 */
export const pruneMessages = Effect.fn("pruneMessages")(function* (days: number | null, batch: number = BATCH) {
  if (days === null) return 0
  const sql = yield* SqlClient.SqlClient
  const cutoff = (yield* now) - days * DAY_MS
  let after: Cursor = { age: -Infinity, id: "" }
  let total = 0
  for (;;) {
    const done = yield* sql.withTransaction(pruneBatch(cutoff, after, batch))
    if (done === null) break
    total += done.deleted
    after = done.next
  }
  yield* emptyTrash()
  return total
}, Effect.orDie)

/** On whichever runner owns the singleton; not even started when the owner keeps messages forever. */
export const MessagePruner = Layer.unwrap(
  Effect.map(OwnerSettingsRef, ({ rules: { keepMessagesDays: days } }) =>
    days === null ? Layer.empty : Singleton.make("MessagePruner", everyHour(pruneMessages(days), "message pruning")),
  ),
)
