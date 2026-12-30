import type { PushReason } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { now } from "../util.ts"

/** Long enough for an open chat to mark the message read, and for a burst to become one notification. */
export const NOTIFY_AFTER_MS = 5_000
/** Each new message lets the notification wait NOTIFY_AFTER_MS again, but never longer than this from the first one. */
export const MAX_WAIT_MS = 30_000

/** `report`: a word about a report or a decision, which an app gets as a plain one. */
export type DeliveryReason = PushReason | "report"

export interface NewDelivery {
  readonly personId: string
  readonly reason: DeliveryReason
}

/** The newest messages a row keeps. More than anyone gets in seconds; it bounds a long retry in a busy Room. */
export const MAX_COVERED = 200

/**
 * One waiting notification per device of each person, for a message or an Inbox item (an approval). A newer one of the
 * same `tag` joins the older; a plain message leaves a finding in place. It starts the wait again (up to MAX_WAIT_MS in all) and the tries too, but never hurries a retry,
 * and leaves the times of one that is being sent alone.
 */
export const addDeliveries = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  what: {
    readonly tag: string
    /** The message; null for the other two. */
    readonly messageId?: string
    readonly inboxItemId?: string
    /** What a reading found, in its own words. */
    readonly finding?: { readonly messageId: string; readonly body: string }
  },
  people: ReadonlyArray<NewDelivery>,
) {
  if (people.length === 0) return
  const t = yield* now
  const list = JSON.stringify(people.map((p) => ({ person_id: p.personId, reason: p.reason })))
  const keep = sql`(x.reason <> 'message' AND EXCLUDED.reason = 'message')`
  yield* sql`
    INSERT INTO push_deliveries AS x (device_id, tag, message_id, inbox_item_id, reason, body, message_ids, due_at, created_at)
    SELECT d.id, ${what.tag}::text, ${what.finding?.messageId ?? null}::text, ${what.inboxItemId ?? null}::text, n.reason,
      ${what.finding?.body ?? null}::text, ${what.messageId === undefined ? [] : [what.messageId]}::text[], ${t + NOTIFY_AFTER_MS}::float8, ${t}::float8
    FROM jsonb_to_recordset(${list}::jsonb) AS n (person_id text, reason text)
    JOIN push_devices d ON d.person_id = n.person_id
    ORDER BY d.id
    ON CONFLICT (device_id, tag) DO UPDATE SET
      message_id = CASE WHEN ${keep} THEN x.message_id ELSE EXCLUDED.message_id END,
      inbox_item_id = EXCLUDED.inbox_item_id,
      reason = CASE WHEN ${keep} THEN x.reason ELSE EXCLUDED.reason END,
      body = CASE WHEN ${keep} THEN x.body ELSE EXCLUDED.body END,
      message_ids = (x.message_ids || EXCLUDED.message_ids)[GREATEST(1,
        cardinality(x.message_ids) + cardinality(EXCLUDED.message_ids) - ${MAX_COVERED - 1}::int):],
      rev = x.rev + 1,
      attempts = CASE WHEN x.sending THEN x.attempts ELSE 0 END,
      due_at = CASE WHEN x.sending THEN x.due_at
        ELSE GREATEST(x.due_at, LEAST(EXCLUDED.due_at, x.created_at + ${MAX_WAIT_MS}::float8)) END`
})
