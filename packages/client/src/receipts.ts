// Checks, read faces, first unread and preloading: derived from the store. Pure, no DOM.
import { isBotMember, type LiveEvent, type Message } from "@nawah/contracts"
import { isMainFlow, sameId } from "./live.ts"
import { sortHome, type Store } from "./store.ts"

export type ReceiptState = "sent" | "delivered" | "read"

/** Only my own live main-flow text counts for checks. */
const isMineText = (store: Store, m: Message) =>
  sameId(m.authorId, store.me?.person.id) && m.deletedAt === null && m.kind === "text" && isMainFlow(m)

/** The checks on one of my messages: the weakest mark across every other member. Null: no checks shown. */
export const messageReceipt = (store: Store, conversationId: string, m: Message): ReceiptState | null => {
  if (!isMineText(store, m)) return null
  const conv = store.conversations[conversationId]
  // In a room a Bot only reads what it is asked about, so it would hold the checks back forever.
  const rs = (conv?.receipts ?? []).filter((r) => conv?.conversation.kind !== "room" || !isBotMember(r.memberId))
  if (rs.length === 0) return "sent"
  if (rs.every((r) => r.readSeq >= m.seq)) return "read"
  return rs.every((r) => r.deliveredSeq >= m.seq) ? "delivered" : "sent"
}

/** Groups only: the readers of my latest message anyone has read, most advanced readers first. */
export const latestReadFaces = (store: Store, conversationId: string) => {
  const conv = store.conversations[conversationId]
  if (conv?.conversation.kind !== "room") return null
  const mine = (store.messages[conversationId] ?? []).filter((m) => isMineText(store, m))
  for (const m of mine.reverse()) {
    const readers = conv.receipts.filter((r) => r.readSeq >= m.seq).sort((a, b) => b.readSeq - a.readSeq)
    if (readers.length > 0) {
      return {
        messageId: m.id,
        memberIds: readers.slice(0, 3).map((r) => r.memberId),
        more: Math.max(0, readers.length - 3),
      }
    }
  }
  return null
}

/** The first main-flow message past the read mark that isn't mine or a Bot step, and how many such messages there are. */
export const firstUnread = (messages: ReadonlyArray<Message>, lastReadSeq: number, meId: string | null) => {
  const unread = messages.filter(
    (m) => isMainFlow(m) && m.seq > lastReadSeq && !sameId(m.authorId, meId) && m.kind !== "bot-step",
  )
  return unread[0] ? { messageId: unread[0].id, count: unread.length } : null
}

/** True while the oldest loaded message is past the read mark: load an older page (the caller caps pages). */
export const needsOlder = (messages: ReadonlyArray<Message>, lastReadSeq: number) =>
  messages.length > 0 && messages[0]!.seq > lastReadSeq + 1

/** The conversation a Home row opens: a chat's own, or a one-room Group's room. */
const rowConversationId = (row: Store["home"][number]) =>
  row.type === "conversation" ? row.conversation.id : row.singleRoomConversationId

/** Conversations to load before they are opened: every unread one, then the newest `limit`, minus loaded ones. */
export const preloadTargets = (store: Store, limit = 10): ReadonlyArray<string> => {
  const open = sortHome(store.home).flatMap((row) => {
    const id = rowConversationId(row)
    return id !== null && !store.messages[id]
      ? [{ id, unread: row.type === "group" ? row.unreadRooms > 0 : row.unread }]
      : []
  })
  const ids = [...open.filter((r) => r.unread), ...open.slice(0, limit)].map((r) => r.id)
  return [...new Set(ids)]
}

/** Delivered marks for every Home conversation whose last seq is known (the Home row's, or a loaded one-room Group's). */
export const deliveredMarks = (store: Store) =>
  store.home.flatMap((row) => {
    const conversationId = rowConversationId(row)
    if (conversationId === null) return []
    const seq =
      row.type === "conversation"
        ? row.lastMessage?.seq
        : store.messages[conversationId]?.reduce((top, m) => Math.max(top, m.seq), 0)
    return seq ? [{ conversationId, seq }] : []
  })

/** The mark to send for a live message someone else wrote in the main flow; the apps batch these. */
export const ackFor = (event: LiveEvent, store: Store) =>
  event._tag === "MessageUpserted" && isMainFlow(event.message) && !sameId(event.message.authorId, store.me?.person.id)
    ? { conversationId: event.message.conversationId, seq: event.message.seq }
    : null
