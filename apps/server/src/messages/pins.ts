import type { ConversationId, MessageId, PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import type { LiveEvents } from "../events/LiveEvents.ts"

/** A pin removed by `dropPins`: whose it was (null: for everyone) and which flow it was in. */
export interface DroppedPin {
  readonly conversationId: string
  readonly threadRootId: string | null
  readonly memberId: string | null
}

/**
 * Tells people the pins of a flow changed: every participant for a shared pin, only the owner of a "for me only" one.
 * `participants` is read lazily, only when a shared pin is among them.
 */
export const publishPinsChanged = Effect.fnUntraced(function* (
  events: LiveEvents["Service"],
  participants: (conversationId: ConversationId) => Effect.Effect<ReadonlyArray<PersonId>>,
  dropped: ReadonlyArray<DroppedPin>,
) {
  const flows = new Map<
    string,
    { conversationId: ConversationId; threadRootId: MessageId | null; shared: boolean; own: Set<string> }
  >()
  for (const d of dropped) {
    const key = `${d.conversationId}|${d.threadRootId ?? ""}`
    const f = flows.get(key) ?? {
      conversationId: d.conversationId as ConversationId,
      threadRootId: d.threadRootId as MessageId | null,
      shared: false,
      own: new Set<string>(),
    }
    if (d.memberId === null) f.shared = true
    else f.own.add(d.memberId)
    flows.set(key, f)
  }
  for (const f of flows.values()) {
    const event = { _tag: "PinsChanged", conversationId: f.conversationId, threadRootId: f.threadRootId } as const
    const to = new Set<string>(f.own)
    if (f.shared) for (const p of yield* participants(f.conversationId)) to.add(p)
    if (to.size > 0) yield* events.publish([...to] as Array<PersonId>, event)
  }
})

/**
 * Removes the pins of these messages (a soft delete keeps the row, so the cascade does not). Call inside the
 * transaction that deleted them; tell people after the commit with `publishPinsChanged`.
 */
export const dropPins = (sql: SqlClient.SqlClient, messageIds: ReadonlyArray<string>) =>
  messageIds.length === 0
    ? Effect.succeed([] as ReadonlyArray<DroppedPin>)
    : sql<DroppedPin>`
        DELETE FROM message_pins WHERE ${sql.in("message_id", messageIds)}
        RETURNING conversation_id, thread_root_id, member_id`
