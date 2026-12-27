import { canIn, channelOfConversation, sameId, type Store } from "@nawah/client"
import type { Message } from "@nawah/contracts"

/** Delete for everyone: mine, or anybody's where I manage messages: in a Room, or as a Channel's admin. (A Chat has no
 *  roles, so `canIn` says yes to everything there.) */
export const mayDelete = (store: Store, m: Message) =>
  sameId(m.authorId, store.me?.person.id) ||
  ((store.conversations[m.conversationId]?.conversation.kind === "room" ||
    channelOfConversation(store, m.conversationId) !== null) &&
    canIn(store, m.conversationId, "ManageMessages"))

/** Delete only for me: everything but a channel, which is the same for everybody, and the one message of a request I
 *  sent, which is all the other one has to answer. */
export const mayHide = (store: Store, m: Message) =>
  channelOfConversation(store, m.conversationId) === null &&
  !sameId(store.conversations[m.conversationId]?.conversation.request?.from, store.me?.person.id)
