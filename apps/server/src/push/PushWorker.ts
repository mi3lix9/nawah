import type { ApprovalId, ConversationId, MessageId, PersonId, PushReason } from "@nawah/contracts"
import { Cause, Effect } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { accessToConversation, topicOfMessage, topicVisible } from "../channels/shared.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "../messages/rows.ts"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { addDeliveries, type DeliveryReason, NOTIFY_AFTER_MS } from "./deliveries.ts"
import { makeNotice, MAX_UNREAD, messageText } from "./notice.ts"
import { type DeviceAddress, type Outcome, PushSender } from "./PushSender.ts"
import { covered, readingPasses, reasonFor, type Standing, standings } from "./rules.ts"
import { PushKeysRef } from "./settings.ts"

const EVERY_MS = 2_000
const BATCH = 50
/** Claimed work that nobody finished (a crash) is taken again after this long. */
const LEASE_MS = 2 * 60_000
export const MAX_ATTEMPTS = 5
const FIRST_RETRY_MS = 30_000
const MAX_RETRY_MS = 3_600_000
/** After a long stop, old news isn't sent. */
export const MAX_AGE_MS = 12 * 3_600_000
/** Of one batch, so somebody's slow push service can't take every place in it. */
export const MAX_PER_PERSON = 3
/** Above MAX_PER_PERSON, so one person's slow sends never hold up the rest of a batch. */
const CONCURRENCY = 16

/** 30 s, 2 min, 8 min, 32 min; later when the push service says so, up to an hour. */
export const retryDelay = (attempt: number, afterMs: number): number =>
  Math.min(MAX_RETRY_MS, Math.max(afterMs, FIRST_RETRY_MS * 4 ** (attempt - 1)))

/** The kind of a failure and nothing else: a database error can quote the row, which holds private text. */
const failureName = (cause: Cause.Cause<unknown>): string => {
  const e = Cause.squash(cause) as { readonly _tag?: unknown; readonly name?: unknown } | null
  return String(e?._tag ?? e?.name ?? "unknown")
}

interface Event {
  readonly id: string
  readonly messageId: string | null
  readonly inboxItemId: string | null
  readonly attempts: number
  readonly createdAt: number
}

/** Turns what happened into one waiting notification per device. */
export const fanOut = Effect.fn("PushWorker.fanOut")(function* () {
  const sql = yield* SqlClient.SqlClient
  const t = yield* now
  const events = yield* sql<Event>`
    UPDATE push_events SET attempts = attempts + 1, due_at = ${t + LEASE_MS}
    WHERE id IN (SELECT id FROM push_events WHERE due_at <= ${t} ORDER BY id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)
    RETURNING id, message_id, inbox_item_id, attempts, created_at`
  const one = Effect.fnUntraced(function* (e: Event) {
    const done = sql`DELETE FROM push_events WHERE id = ${e.id}`
    if (e.attempts > MAX_ATTEMPTS || e.createdAt < t - MAX_AGE_MS) return yield* done
    if (e.messageId !== null) {
      const [m] = yield* sql<{ conversationId: string }>`
        SELECT conversation_id FROM messages WHERE id = ${e.messageId}`
      const people = m
        ? (yield* standings(sql, e.messageId, null)).flatMap((s) => {
            const reason = reasonFor(s)
            return reason === null ? [] : [{ personId: s.personId, reason }]
          })
        : []
      if (m) yield* addDeliveries(sql, { tag: m.conversationId, messageId: e.messageId }, people)
    } else {
      const [i] = yield* sql<{ personId: string; approvalId: string | null }>`
        SELECT i.person_id, i.approval_id FROM inbox_items i
        WHERE i.id = ${e.inboxItemId} AND (i.approval_id IS NOT NULL OR i.notice IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM push_settings s WHERE s.person_id = i.person_id AND NOT s.enabled)`
      if (i)
        yield* addDeliveries(
          sql,
          { tag: i.approvalId === null ? "reports" : `a:${i.approvalId}`, inboxItemId: e.inboxItemId! },
          [{ personId: i.personId, reason: i.approvalId === null ? "report" : "approval" }],
        )
    }
    return yield* done
  })
  yield* Effect.forEach(
    events.toSorted((a, b) => (a.id < b.id ? -1 : 1)),
    (e) =>
      sql
        .withTransaction(one(e))
        .pipe(
          Effect.catchCause((cause) =>
            Effect.logError("a push event failed").pipe(
              Effect.annotateLogs({ eventId: e.id, failure: failureName(cause) }),
            ),
          ),
        ),
    { discard: true },
  )
  return events.length
})

interface Delivery {
  readonly deviceId: string
  readonly tag: string
  readonly messageId: string | null
  readonly inboxItemId: string | null
  readonly reason: DeliveryReason
  readonly body: string | null
  readonly messageIds: ReadonlyArray<string>
  readonly rev: number
  readonly attempts: number
  readonly createdAt: number
}

/**
 * What a chat's waiting notification says now; null: nothing in it is theirs to get any more. A finding is tried first;
 * then the best of the messages the row covers that still qualifies, so a message that was deleted or read never takes
 * the others with it.
 */
const chatNotice = Effect.fnUntraced(function* (d: Delivery, me: PersonId, hideText: boolean) {
  const sql = yield* SqlClient.SqlClient
  const oldest = (yield* now) - MAX_AGE_MS
  if (d.messageId !== null && (d.reason === "about-me" || d.reason === "words") && d.createdAt >= oldest) {
    const [s] = yield* standings(sql, d.messageId, me)
    const found = s && readingPasses(s, d.reason) ? yield* messageNotice(d, s, d.reason, d.body, me, hideText) : null
    if (found !== null) return found
  }
  for (const s of yield* covered(sql, me, d.messageIds, oldest)) {
    const reason = reasonFor(s)
    const notice = reason === null ? null : yield* messageNotice(d, s, reason, null, me, hideText)
    if (notice !== null) return notice
  }
  return null
})

/** The notification of one message, when they can still read it. `words`: a reading's, instead of the message's text. */
const messageNotice = Effect.fnUntraced(function* (
  d: Delivery,
  s: Standing,
  reason: PushReason,
  words: string | null,
  me: PersonId,
  hideText: boolean,
) {
  const sql = yield* SqlClient.SqlClient
  const conversations = yield* ConversationService
  const workspace = yield* Workspace
  const [row] =
    yield* sql<MessageRow>`SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE m.id = ${s.messageId}`
  if (!row) return null
  // The same gate as reading the chat, then what only a Channel and a workspace add to it.
  const conversationId = row.conversationId as ConversationId
  const open = yield* conversations.require(conversationId, me).pipe(Effect.option)
  if (open._tag === "None") return null
  const { conversation } = open.value
  if (conversation.groupId !== null && !(yield* workspace.shows(conversation.groupId))) return null
  const [message] = yield* loadMessages(sql, [row], me)
  if (conversation.kind === "channel") {
    const access = yield* accessToConversation(sql, conversationId, me)
    if (!access?.canRead || !topicVisible(access, yield* topicOfMessage(sql, message!))) return null
  }
  const [names] = yield* sql<{
    author: string | null
    groupName: string | null
    roomName: string | null
    channelName: string | null
    unread: number
  }>`
    SELECT COALESCE((SELECT display_name FROM accounts WHERE id = ${message!.authorId}),
                    (SELECT name FROM outside_contacts WHERE id = ${message!.authorId})) AS author,
      g.name AS group_name, r.name AS room_name, ch.name AS channel_name,
      (SELECT count(*) FROM (
        SELECT 1 FROM messages x
        WHERE x.conversation_id = c.id AND x.author_id <> ${me} AND x.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM message_hides mh WHERE mh.member_id = ${me} AND mh.message_id = x.id)
          AND NOT EXISTS (SELECT 1 FROM withheld wh WHERE wh.item_id = x.id)
          AND x.kind IN ('text', 'bot-reply', 'bot-html')
          AND CASE WHEN ${s.mainFlow}
            THEN (x.thread_root_id IS NULL OR x.also_sent_to_room)
              AND x.seq > (SELECT p.last_read_seq FROM participants p WHERE p.conversation_id = c.id AND p.member_id = ${me})
            ELSE x.thread_root_id = ${message!.threadRootId}
              AND x.seq > COALESCE((SELECT tr.read_seq FROM thread_reads tr
                                    WHERE tr.root_id = ${message!.threadRootId} AND tr.member_id = ${me}), 0) END
        LIMIT ${MAX_UNREAD}) u)::int AS unread
    FROM conversations c LEFT JOIN groups g ON g.id = c.group_id LEFT JOIN rooms r ON r.conversation_id = c.id
      LEFT JOIN channels ch ON ch.id = c.channel_id
    WHERE c.id = ${conversationId}`
  // An unsigned post's author is its channel (`loadMessages` masked it), which has no account.
  const author = names?.author ?? null
  const place = names?.roomName
    ? [names.groupName, names.roomName].filter((n) => n !== null).join(" · ")
    : (names?.channelName ?? null)
  const said = words ?? messageText(message!)
  return makeNotice(
    {
      tag: d.tag,
      title: place ?? author ?? "Nawah",
      // A reading's words already say who; a Chat's title does.
      body: place === null || author === null || words !== null ? said : `${author}: ${said}`,
      reason,
      muted: s.mutes.length > 0,
      unread: names?.unread ?? 1,
      conversationId,
      threadRootId: message!.threadRootId,
      messageId: message!.id,
      approvalId: null,
    },
    hideText,
  )
})

/** The notification of an approval, while its Bot is still theirs and still waits. A mute doesn't stop it. */
const approvalNotice = Effect.fnUntraced(function* (d: Delivery, me: PersonId, hideText: boolean) {
  const sql = yield* SqlClient.SqlClient
  const workspace = yield* Workspace
  const [a] = yield* sql<{ approvalId: string; conversationId: string; preview: string; botName: string }>`
    SELECT a.id AS approval_id, a.conversation_id, i.preview, ac.display_name AS bot_name
    FROM inbox_items i JOIN approvals a ON a.id = i.approval_id JOIN bots b ON b.id = a.bot_id
    JOIN accounts ac ON ac.id = b.id LEFT JOIN person_status ps ON ps.person_id = i.person_id
    WHERE i.id = ${d.inboxItemId} AND i.person_id = ${me} AND i.read_at IS NULL
      AND a.state = 'pending' AND b.owner_id = ${me} AND NOT (COALESCE(ps.dnd, false) AND COALESCE(ps.dnd_until > ${yield* now}, true))
      AND ${workspace.conversationShown(sql`a.conversation_id`)}`
  if (!a) return null
  return makeNotice(
    {
      tag: d.tag,
      title: a.botName,
      body: a.preview,
      reason: "approval",
      muted: false,
      unread: 1,
      conversationId: a.conversationId as ConversationId,
      threadRootId: null as MessageId | null,
      messageId: null,
      approvalId: a.approvalId as ApprovalId,
    },
    hideText,
  )
})

/** The notification of a word about a report or a decision. It never says what was reported or decided. */
const reportNotice = Effect.fnUntraced(function* (d: Delivery, me: PersonId) {
  const sql = yield* SqlClient.SqlClient
  const [i] = yield* sql<{ preview: string }>`
    SELECT preview FROM inbox_items
    WHERE id = ${d.inboxItemId} AND person_id = ${me} AND notice IS NOT NULL AND read_at IS NULL`
  if (!i) return null
  return makeNotice(
    {
      tag: d.tag,
      title: "Nawah",
      body: i.preview,
      // An app knows no other word for it: a tap opens the Inbox, since it names no chat.
      reason: "message",
      muted: false,
      unread: 1,
      conversationId: null,
      threadRootId: null,
      messageId: null,
      approvalId: null,
    },
    false,
  )
})

/** Sends one batch of what is due, checking every rule again first. Returns how many it took. */
export const deliver = Effect.fn("PushWorker.deliver")(function* () {
  const sql = yield* SqlClient.SqlClient
  const sender = yield* PushSender
  const workspace = yield* Workspace
  const t = yield* now
  const due = yield* sql<Delivery>`
    UPDATE push_deliveries SET attempts = attempts + 1, sending = true, due_at = ${t + LEASE_MS}
    WHERE (device_id, tag) IN (
      SELECT x.device_id, x.tag FROM push_deliveries x
      WHERE x.due_at <= ${t} AND (x.device_id, x.tag) IN (
        SELECT y.device_id, y.tag FROM (
          SELECT q.device_id, q.tag, q.due_at,
            row_number() OVER (PARTITION BY d.person_id ORDER BY q.due_at, q.device_id, q.tag) AS nth
          FROM push_deliveries q JOIN push_devices d ON d.id = q.device_id WHERE q.due_at <= ${t}) y
        WHERE y.nth <= ${MAX_PER_PERSON} ORDER BY y.due_at LIMIT ${BATCH})
      FOR UPDATE SKIP LOCKED)
    RETURNING device_id, tag, message_id, inbox_item_id, reason, body, message_ids, rev, attempts, created_at`

  /**
   * This one is over, with the messages it had when it was taken. What joined it since then is left, with its own wait
   * and tries: `rev` says so, whichever of the two transactions came first.
   */
  const finish = Effect.fnUntraced(function* (d: Delivery) {
    const gone = yield* sql`
      DELETE FROM push_deliveries WHERE device_id = ${d.deviceId} AND tag = ${d.tag} AND rev = ${d.rev} RETURNING tag`
    if (gone.length === 0)
      yield* sql`
        UPDATE push_deliveries SET attempts = 0, sending = false, created_at = ${yield* now},
          due_at = ${(yield* now) + NOTIFY_AFTER_MS},
          message_ids = ARRAY(SELECT u.id FROM unnest(message_ids) WITH ORDINALITY AS u (id, n)
                              WHERE NOT u.id = ANY (${d.messageIds}::text[]) ORDER BY u.n),
          -- A finding that is over too, unless a newer one took its place.
          reason = CASE WHEN message_id = ${d.messageId}::text THEN 'message' ELSE reason END,
          body = CASE WHEN message_id = ${d.messageId}::text THEN NULL ELSE body END,
          message_id = CASE WHEN message_id = ${d.messageId}::text THEN NULL ELSE message_id END
        WHERE device_id = ${d.deviceId} AND tag = ${d.tag}`
  })
  const forget = (deviceId: string) => sql`DELETE FROM push_devices WHERE id = ${deviceId}`

  const one = Effect.fnUntraced(function* (d: Delivery) {
    // A chat's old messages are left out one by one (`chatNotice`); an approval is old as a whole.
    if (
      d.attempts > MAX_ATTEMPTS ||
      ((d.reason === "approval" || d.reason === "report") && d.createdAt < t - MAX_AGE_MS)
    )
      return yield* finish(d)
    const [device] = yield* sql<DeviceAddress & { personId: PersonId; enabled: boolean; hideText: boolean }>`
      SELECT d.id, d.kind, d.address, d.p256dh, d.auth, d.person_id,
        COALESCE(ps.enabled, true) AS enabled, COALESCE(ps.hide_text, false) AS hide_text
      FROM push_devices d JOIN sessions s ON s.id = d.session_id AND s.expires_at > ${t}
      LEFT JOIN push_settings ps ON ps.person_id = d.person_id WHERE d.id = ${d.deviceId}`
    // Its session ended, or the person was removed from the server: nothing goes there again.
    if (!device || !(yield* workspace.allowed(device.personId))) return yield* forget(d.deviceId)
    if (!device.enabled) return yield* finish(d)
    const found = yield* d.reason === "approval"
      ? approvalNotice(d, device.personId, device.hideText)
      : d.reason === "report"
        ? reportNotice(d, device.personId)
        : chatNotice(d, device.personId, device.hideText)
    if (found === null) return yield* finish(d)
    // Stopping the server may cut the request short, but never between the answer and what it means for the row.
    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.flatMap(restore(sender.send(device, found)), (outcome) => settle(d, device.kind, outcome)),
    )
  })

  const settle = Effect.fnUntraced(function* (d: Delivery, kind: string, outcome: Outcome) {
    switch (outcome._tag) {
      case "sent":
        return yield* finish(d)
      case "gone":
        return yield* forget(d.deviceId)
      case "refused":
        yield* Effect.logWarning("A notification was refused").pipe(
          Effect.annotateLogs({ deviceId: d.deviceId, kind, reason: outcome.reason }),
        )
        return yield* finish(d)
      case "retry": {
        // What joined during the send brings new tries, also for one that was on its last.
        const again = yield* sql`
          UPDATE push_deliveries SET sending = false, attempts = CASE WHEN rev <> ${d.rev} THEN 0 ELSE attempts END,
            due_at = ${(yield* now) + retryDelay(d.attempts, outcome.afterMs)}
          WHERE device_id = ${d.deviceId} AND tag = ${d.tag} AND (rev <> ${d.rev} OR ${d.attempts < MAX_ATTEMPTS})
          RETURNING tag`
        if (again.length > 0) return
        yield* Effect.logWarning("A notification was given up").pipe(
          Effect.annotateLogs({ deviceId: d.deviceId, kind, reason: outcome.reason }),
        )
        return yield* finish(d)
      }
    }
  })

  yield* Effect.forEach(
    due,
    (d) =>
      one(d).pipe(
        Effect.catchCause((cause) =>
          Effect.logError("a notification failed").pipe(
            Effect.annotateLogs({ deviceId: d.deviceId, failure: failureName(cause) }),
          ),
        ),
      ),
    { concurrency: CONCURRENCY, discard: true },
  )
  return due.length
})

/** A pause on the real clock, so a test's clock never runs the worker (see AutomationScheduler). */
const pause = (ms: number) =>
  Effect.callback<void>((resume) => {
    const timer = setTimeout(() => resume(Effect.void), ms)
    return Effect.sync(() => clearTimeout(timer))
  })

/** Runs `step` for as long as the worker lives, with a pause when it found nothing to do. A failed step is logged. */
export const loop = <E, R>(name: string, step: Effect.Effect<number, E, R>) =>
  step.pipe(
    Effect.catchCause((cause) =>
      Effect.logError(`push: ${name} failed`).pipe(Effect.annotateLogs({ failure: failureName(cause) }), Effect.as(0)),
    ),
    Effect.flatMap((did) => (did === 0 ? pause(EVERY_MS) : Effect.void)),
    Effect.forever,
  )

/**
 * Two loops that don't wait for each other: a slow push service holds up neither what happens meanwhile nor its place
 * in a chat's waiting notification. Interrupting this ends both.
 */
export const pushLoops = Effect.suspend(() =>
  Effect.all([loop("taking up messages", fanOut()), loop("sending", deliver())], {
    concurrency: "unbounded",
    discard: true,
  }),
)

/** On whichever runner owns the singleton. Idle while push is off. */
export const PushWorker = Singleton.make(
  "PushWorker",
  Effect.flatMap(Effect.service(PushKeysRef), ({ worker }) => (worker ? pushLoops : Effect.never)),
)
