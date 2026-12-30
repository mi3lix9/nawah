import type { InboxItem, MessageId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { now } from "../util.ts"
import { PushKeysRef } from "./settings.ts"

const KINDS = new Set(["text", "bot-reply", "bot-html"])

/**
 * Writes down that something may notify people, in the transaction that made it: one row, whoever it concerns. The
 * worker does the rest, so a send never waits on push and a restart loses nothing. Does nothing while push is off.
 */
export class PushQueue extends Context.Service<
  PushQueue,
  {
    /** A new message. Only what people and Bots say counts. */
    message(id: MessageId, kind: string): Effect.Effect<void>
    /** New Inbox items: the approvals, and words about reports and decisions. Mentions and replies come with their message. */
    inbox(items: ReadonlyArray<InboxItem>): Effect.Effect<void>
  }
>()("@nawah/server/push/PushQueue") {
  static readonly layer = Layer.effect(
    PushQueue,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const keys = yield* PushKeysRef
      const on = keys.web !== null || keys.fcm !== null
      const add = Effect.fnUntraced(function* (messageId: string | null, itemId: string | null) {
        const t = yield* now
        yield* sql`
          INSERT INTO push_events (id, message_id, inbox_item_id, due_at, created_at)
          VALUES (${`pe_${Bun.randomUUIDv7()}`}, ${messageId}, ${itemId}, ${t}, ${t})`
      }, Effect.orDie)
      return PushQueue.of({
        message: (id, kind) => (on && KINDS.has(kind) ? add(id, null) : Effect.void),
        inbox: (items) =>
          on
            ? Effect.forEach(
                items.filter((i) => i.kind === "approval" || i.notice !== null),
                (i) => add(null, i.id),
                { discard: true },
              )
            : Effect.void,
      })
    }),
  )
}
