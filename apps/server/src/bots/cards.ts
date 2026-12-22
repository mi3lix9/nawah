import type { Approval, BotId, ConversationId, MessageId, PersonId, TurnId } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import type { ConversationService } from "../conversations/ConversationService.ts"
import type { LiveEvents } from "../events/LiveEvents.ts"
import type { InboxService } from "../inbox/InboxService.ts"
import type { MessageService } from "../messages/MessageService.ts"
import { asMember } from "../util.ts"
import { defaultRoom } from "./kinds.ts"

// An Approval is answered on its card, a message: without one its owner can see, the turn would wait for ever.

/**
 * Posts the Approval's card. Everyone in the turn's conversation sees that the Bot waits; only the owner gets the
 * details. An owner who isn't in that conversation (a guest call, someone else's Bot Chat, a private room) also gets a
 * card in their Bot Chat, or for a "group" Bot in its default room. false: there is none the owner can answer on.
 */
export const postCards = (
  services: {
    readonly sql: SqlClient.SqlClient
    readonly messages: MessageService["Service"]
    readonly conversations: ConversationService["Service"]
  },
  approval: Approval,
  at: {
    readonly ownerId: PersonId
    readonly threadRootId: MessageId | null
    readonly guest: boolean
  },
) =>
  Effect.gen(function* () {
    const { sql, messages, conversations } = services
    const { botId, conversationId } = approval
    const card = (to: ConversationId, threadRootId: MessageId | null, guest: boolean) =>
      messages
        .send({
          conversationId: to,
          authorId: botId,
          // The web and mobile read these exact words while the card is open.
          body: approval.questions ? "Asks a question" : "Needs approval",
          clientId: null,
          threadRootId,
          alsoSentToRoom: false,
          kind: "approval",
          botTurnId: approval.turnId as TurnId,
          guest,
          ref: approval.id,
          deciderId: asMember(at.ownerId),
        })
        .pipe(
          Effect.as(true),
          Effect.catchCause((cause) => Effect.logWarning(`no approval card in ${to}`, cause).pipe(Effect.as(false))),
        )
    const shown = yield* card(conversationId, at.threadRootId, at.guest)
    const [here] = yield* sql<{ owner: boolean; kind: string }>`
      SELECT b.kind, EXISTS (
        SELECT 1 FROM participants p WHERE p.conversation_id = ${conversationId} AND p.member_id = b.owner_id) AS owner
      FROM bots b WHERE b.id = ${botId}`.pipe(Effect.orDie)
    if (here?.owner) return shown
    const place =
      here?.kind === "group" ? yield* defaultRoom(sql, botId) : (yield* conversations.openBotChat(at.ownerId, botId)).id
    if (place === null) return false
    const anchor = yield* messages
      .send({
        conversationId: place,
        authorId: botId,
        body: "Approval · Asked in another conversation",
        clientId: null,
        threadRootId: null,
        alsoSentToRoom: false,
        kind: "system",
        ref: "automation-run",
      })
      .pipe(Effect.option)
    return anchor._tag === "Some" && (yield* card(place, anchor.value.id, false))
  })

/** Why a request was refused: `postCards` found no place for its card. */
export const NO_CARD = "It needed your Approval, but there is no conversation left to ask you in"

/** A line for the owner alone, in their Inbox. A "mention", so older apps can read it. */
export const tellOwner = (
  services: { readonly inbox: InboxService["Service"]; readonly events: LiveEvents["Service"] },
  ownerId: PersonId,
  botId: BotId,
  words: string,
  conversationId: ConversationId | null = null,
) =>
  Effect.gen(function* () {
    const [item] = yield* services.inbox.create([
      { personId: ownerId, kind: "mention", actorId: asMember(botId), conversationId, preview: words.slice(0, 140) },
    ])
    if (item) yield* services.events.publish([ownerId], { _tag: "InboxCreated", item })
  })
