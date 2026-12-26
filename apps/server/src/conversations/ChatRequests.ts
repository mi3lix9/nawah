import { Forbidden, Invalid, NotFound, type ConversationId, type MessageId, type PersonId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { LiveEvents } from "../events/LiveEvents.ts"
import { HideService } from "../messages/HideService.ts"
import { now } from "../util.ts"
import { ConversationService } from "./ConversationService.ts"

/**
 * Turning a Chat request down. Whoever sent it isn't told: for them it stays a request nobody accepted. Making one and
 * accepting it live in `ConversationService` (`openChat`, `acceptRequest`).
 */
export class ChatRequests extends Context.Service<
  ChatRequests,
  {
    /** Off my list, with its message. Invalid when it isn't a request any more, Forbidden for whoever sent it. */
    delete(me: PersonId, conversationId: ConversationId): Effect.Effect<void, NotFound | Forbidden | Invalid>
    /** The request `from` sent me, if there is one: blocking them deletes it. */
    deleteFrom(me: PersonId, from: PersonId): Effect.Effect<void>
  }
>()("@nawah/server/conversations/ChatRequests") {
  static readonly layer = Layer.effect(
    ChatRequests,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const conversations = yield* ConversationService
      const hides = yield* HideService
      const events = yield* LiveEvents

      const drop = Effect.fnUntraced(function* (me: PersonId, conversationId: ConversationId) {
        yield* sql`UPDATE chat_requests SET deleted_at = ${yield* now}
                   WHERE conversation_id = ${conversationId} AND to_id = ${me} AND deleted_at IS NULL`.pipe(
          Effect.orDie,
        )
        const said = yield* sql<{ id: string }>`
          SELECT id FROM messages WHERE conversation_id = ${conversationId} ORDER BY seq LIMIT 100`.pipe(Effect.orDie)
        yield* hides
          .hide(
            me,
            said.map((m) => m.id as MessageId),
          )
          .pipe(Effect.ignore)
        yield* events.publish([me], { _tag: "HomeRowRemoved", conversationId, groupId: null })
      })

      const del = Effect.fn("ChatRequests.delete")(function* (me: PersonId, conversationId: ConversationId) {
        const { conversation } = yield* conversations.require(conversationId, me)
        if (conversation.request === null) return yield* new Invalid({ message: "This Chat isn't a request" })
        if (conversation.request.to !== me) return yield* new Forbidden({ message: "Only they can delete it" })
        yield* drop(me, conversationId)
      })

      const deleteFrom = Effect.fn("ChatRequests.deleteFrom")(function* (me: PersonId, from: PersonId) {
        const rows = yield* sql<{ id: string }>`
          SELECT conversation_id AS id FROM chat_requests
          WHERE from_id = ${from} AND to_id = ${me} AND sent_at IS NOT NULL AND deleted_at IS NULL`.pipe(Effect.orDie)
        for (const r of rows) yield* drop(me, r.id as ConversationId)
      })

      return ChatRequests.of({ delete: del, deleteFrom })
    }),
  )
}
