import type { ConversationId, MessageId, NotifyReason, PersonId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { addDeliveries } from "./deliveries.ts"
import { readingPasses, standings } from "./rules.ts"
import { PushKeysRef } from "./settings.ts"

/** What a reading found for one person in a chat they muted. */
export interface Finding {
  readonly personId: PersonId
  /** The message it comes from: access and "already read" are judged by it, and a tap opens it. */
  readonly messageId: MessageId
  readonly conversationId: ConversationId
  readonly reason: Extract<NotifyReason, "about-me" | "words">
  /** What the notification says, plain text. Only this person gets it, and it is deleted once sent. */
  readonly text: string
}

/** What other parts of the server call to notify somebody. Messages and approvals notify by themselves (`PushQueue`). */
export class PushService extends Context.Service<
  PushService,
  {
    /**
     * Notifies one person of a reading's finding. Safe to call for anyone: it does nothing when push is off, or when
     * the chat isn't muted, the exception behind `reason` is off, the message was read, is gone or can't be read by
     * them, or it already notified them as a mention or reply. All of it is checked again when it is sent.
     */
    notify(finding: Finding): Effect.Effect<void>
  }
>()("@nawah/server/push/PushService") {
  static readonly layer = Layer.effect(
    PushService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const keys = yield* PushKeysRef
      const on = keys.web !== null || keys.fcm !== null
      return PushService.of({
        notify: Effect.fn("PushService.notify")(function* (f: Finding) {
          if (!on || f.text.trim() === "") return
          const [here] = yield* sql`
            SELECT 1 FROM messages WHERE id = ${f.messageId} AND conversation_id = ${f.conversationId}`
          const [standing] = here ? yield* standings(sql, f.messageId, f.personId) : []
          if (!standing || !readingPasses(standing, f.reason)) return
          yield* addDeliveries(sql, { tag: f.conversationId, finding: { messageId: f.messageId, body: f.text } }, [
            { personId: f.personId, reason: f.reason },
          ])
        }, Effect.orDie),
      })
    }),
  )
}
