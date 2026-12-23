import type { ConversationId, PersonId, PrivateMessageId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { NowLines } from "./NowLines.ts"
import { PrivateMessages } from "./PrivateMessages.ts"
import { SummaryEvents } from "./SummaryEvents.ts"

/**
 * Tells people what the database's triggers took away (migration 0051): a deleted source, a lost room, summaries turned
 * off; and who joined a Group that a Bot reads. Asked right after an edit, a delete, a join or a leave, and every
 * scheduler round for all the rest.
 */
export class SummaryChanges extends Context.Service<
  SummaryChanges,
  {
    /** Handles every noted change. */
    readonly drain: Effect.Effect<void>
  }
>()("@nawah/server/summaries/SummaryChanges") {
  static readonly layer = Layer.effect(
    SummaryChanges,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const events = yield* SummaryEvents
      const messages = yield* PrivateMessages
      const lines = yield* NowLines

      const round = Effect.gen(function* () {
        const noted = yield* sql<{
          /** null: `personId` joined a Group that a Bot reads. */
          conversationId: ConversationId | null
          personId: PersonId | null
          privateMessageId: PrivateMessageId | null
        }>`DELETE FROM summary_changes RETURNING conversation_id, person_id, private_message_id`
        const conversations = new Set<ConversationId>()
        for (const { conversationId, personId, privateMessageId } of noted) {
          if (conversationId === null) {
            if (personId !== null) yield* events.publish(personId, { _tag: "Changed", what: "group-settings" })
          } else if (personId === null) conversations.add(conversationId)
          else if (privateMessageId === null)
            yield* events.publish(personId, { _tag: "NowLineChanged", conversationId, line: null })
          else yield* events.publish(personId, { _tag: "PrivateMessageRemoved", id: privateMessageId, conversationId })
        }
        for (const conversationId of conversations) {
          yield* messages.itemsChanged(conversationId)
          yield* lines.announce(conversationId)
        }
        return noted.length
      }).pipe(Effect.orDie)

      const drain = Effect.fn("SummaryChanges.drain")(function* () {
        // Handling a change may note another (a topics message left without items): a few rounds are plenty.
        for (let i = 0; i < 5; i++) if ((yield* round) === 0) return
      })

      return SummaryChanges.of({ drain: drain() })
    }),
  )
}
