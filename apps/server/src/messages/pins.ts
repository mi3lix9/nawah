import type { PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import type { LiveEvents } from "../events/LiveEvents.ts"
import { publishMessage } from "./publish.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "./rows.ts"

/**
 * Tells everyone who can see the conversation that these messages changed, as `MessageUpserted` (each carries its
 * shared `pinnedAt`/`pinnedBy`). There is no pin event of its own: older clients can't decode one. A pin "for me only"
 * publishes nothing (the session that made it gets the list back from the RPC).
 */
export const publishPinned = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  events: LiveEvents["Service"],
  persons: ReadonlyArray<PersonId>,
  messageIds: ReadonlyArray<string>,
) {
  if (messageIds.length === 0 || persons.length === 0) return
  const rows = yield* sql<MessageRow>`
    SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE ${sql.in("m.id", messageIds)} ORDER BY m.seq`.pipe(
    Effect.orDie,
  )
  for (const message of yield* loadMessages(sql, rows).pipe(Effect.orDie))
    yield* publishMessage(sql, events, persons, message)
})

/**
 * Removes the shared and personal pins of these messages (a soft delete keeps the row, so the cascade does not).
 * Call inside the transaction that deleted them, so the message published after it carries no `pinnedAt`.
 */
export const dropPins = (sql: SqlClient.SqlClient, messageIds: ReadonlyArray<string>) =>
  messageIds.length === 0 ? Effect.void : sql`DELETE FROM message_pins WHERE ${sql.in("message_id", messageIds)}`
