import type { ConversationId, MediaId, MessageId, SharedKind } from "@nawah/contracts"
import { Effect } from "effect"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { ChatRequests } from "../conversations/ChatRequests.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { HideService } from "../messages/HideService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { SummaryChanges } from "../summaries/SummaryChanges.ts"

/** Messages and Chat requests that came after NawahRpcs was full (contracts: `AgentRpcs`). */
export const chatHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const messages = yield* MessageService
  const hides = yield* HideService
  const conversations = yield* ConversationService
  const requests = yield* ChatRequests
  /** What summaries said about a message goes with it. */
  const forget = (yield* SummaryChanges).drain.pipe(Effect.ignoreCause)
  return {
    "messages.hide": (p: { readonly messageIds: ReadonlyArray<MessageId> }) =>
      hides.hide(me, p.messageIds).pipe(Effect.tap(forget)),
    "messages.deleteItem": (p: { readonly messageId: MessageId; readonly mediaId: MediaId }) =>
      messages.deleteItem(me, p.messageId, p.mediaId).pipe(Effect.tap(forget)),
    "messages.shared": (p: {
      readonly conversationId: ConversationId
      readonly kind: SharedKind
      readonly beforeSeq: number | null
      readonly limit: number
    }) => messages.shared(me, p.conversationId, p.kind, p.beforeSeq, p.limit),
    "chats.acceptRequest": (p: { readonly conversationId: ConversationId }) =>
      conversations.acceptRequest(me, p.conversationId),
    "chats.deleteRequest": (p: { readonly conversationId: ConversationId }) => requests.delete(me, p.conversationId),
  }
})
