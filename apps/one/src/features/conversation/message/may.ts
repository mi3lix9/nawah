import { canIn, channelOfConversation, sameId, type Store } from "@nawah/client"
import type { Message } from "@nawah/contracts"

/** Delete for everyone: mine, or in a Room where I manage messages anybody's. (A Chat has no roles, so `canIn` says yes to
 *  everything there.) */
export const mayDelete = (store: Store, m: Message) =>
  sameId(m.authorId, store.me?.person.id) ||
  (store.conversations[m.conversationId]?.conversation.kind === "room" &&
    canIn(store, m.conversationId, "ManageMessages"))

/** Delete only for me: everything but a channel, which is the same for everybody. */
export const mayHide = (store: Store, m: Message) => channelOfConversation(store, m.conversationId) === null
