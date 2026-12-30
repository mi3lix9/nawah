// A notification on this device: has what it tells me been read, and where a press on it goes.
import type { PushNotice } from "@nawah/contracts"
import { groupOfConversation, type Store } from "./store.ts"

/** Is the message itself, or a newer one, among these? Message ids sort by when they were made. */
const heardOf = (n: PushNotice, messages: ReadonlyArray<{ readonly id: string }>) =>
  n.messageId !== null && messages.some((m) => m.id >= n.messageId!)

/**
 * I read what it is about, here or on another device: it has no business on the screen any more. False when the store
 * can't tell: a Group or Thread that isn't loaded, or a message it hasn't heard of yet. A phone that was asleep still
 * says "read" of a chat that has news.
 */
export const noticeRead = (store: Store, n: PushNotice): boolean => {
  if (n.approvalId !== null) {
    const item = store.inbox.find((i) => i.approvalId === n.approvalId)
    return item !== undefined && item.readAt !== null
  }
  if (n.threadRootId !== null) {
    return store.threadUnread[n.threadRootId] === false && heardOf(n, store.threads[n.threadRootId] ?? [])
  }
  if (n.conversationId === null) return false
  const loaded = store.messages[n.conversationId] ?? []
  const room = groupOfConversation(store, n.conversationId)?.room
  if (room) return !room.unread && heardOf(n, loaded)
  const feed = [...Object.values(store.channels), ...Object.values(store.channelPeeks)]
  const channel = feed.find((r) => r.channel.conversationId === n.conversationId)
  if (channel) return channel.unreadPosts === 0 && heardOf(n, channel.lastPost ? [...loaded, channel.lastPost] : loaded)
  const row = store.home.find((r) => r.type === "conversation" && r.conversation.id === n.conversationId)
  if (row?.type !== "conversation" || row.unread) return false
  return heardOf(n, row.lastMessage ? [...loaded, row.lastMessage] : loaded)
}
