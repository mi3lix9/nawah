// Checks, read faces, first unread and preloading: derived from the store. Pure, no DOM.
import { kept } from "./alike.ts"
import { GROUP_EVENT_REF, isBotMember, type LiveEvent, type Message, type MessageReceipt } from "@nawah/contracts"
import { isMainFlow, sameId } from "./live.ts"
import { timeLabel } from "./select.ts"
import { tClient } from "./messages.ts"
import { sortHome, type ConversationView, type Store } from "./store.ts"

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
    (m) =>
      isMainFlow(m) &&
      m.seq > lastReadSeq &&
      !sameId(m.authorId, meId) &&
      m.kind !== "bot-step" &&
      m.ref !== GROUP_EVENT_REF &&
      m.deletedAt === null,
  )
  return unread[0] ? { messageId: unread[0].id, count: unread.length } : null
}

/** True while the oldest loaded message is past the read mark: load an older page (the caller caps pages). */
export const needsOlder = (messages: ReadonlyArray<Message>, lastReadSeq: number) =>
  messages.length > 0 && messages[0]!.seq > lastReadSeq + 1

/** The conversation a Home row opens: a chat's own, or a one-room Group's room. */
const rowConversationId = (row: Store["home"][number]) =>
  row.type === "conversation" ? row.conversation.id : row.singleRoomConversationId

/** Preloads in flight at once. */
export const PRELOAD_CONCURRENCY = 4

/**
 * Conversations to load before they are opened: the newest `unread` unread ones, then the newest `newest`.
 * Loaded ones count too, so a reconnect refreshes them.
 */
export const preloadTargets = (store: Store, cap = { unread: 20, newest: 10 }): ReadonlyArray<string> => {
  const rows = sortHome(store.home).flatMap((row) => {
    const id = rowConversationId(row)
    return id !== null ? [{ id, unread: row.type === "group" ? row.unreadRooms > 0 : row.unread }] : []
  })
  const ids = [...rows.filter((r) => r.unread).slice(0, cap.unread), ...rows.slice(0, cap.newest)].map((r) => r.id)
  return [...new Set(ids)]
}

/** The mark to send for a live message someone else wrote in the main flow; the apps batch these. */
export const ackFor = (event: LiveEvent, store: Store) =>
  event._tag === "MessageUpserted" && isMainFlow(event.message) && !sameId(event.message.authorId, store.me?.person.id)
    ? { conversationId: event.message.conversationId, seq: event.message.seq }
    : null

/** Delivered marks for one `conversations.markDelivered` call: one per conversation, its highest seq. */
export const mergeMarks = <M extends { readonly conversationId: string; readonly seq: number }>(
  marks: ReadonlyArray<M>,
): ReadonlyArray<M> => {
  const top = new Map<string, M>()
  for (const m of marks) if ((top.get(m.conversationId)?.seq ?? -1) < m.seq) top.set(m.conversationId, m)
  return [...top.values()]
}

/** `xs` in parts of at most `n`; `markDelivered` takes 100 marks a call. */
export const chunks = <A>(xs: ReadonlyArray<A>, n = 100): ReadonlyArray<ReadonlyArray<A>> =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n))

/** One member's line in "Read by": "Read 14:02", "Read" once the time is gone (48 h), "Delivered 14:01", … */
export const receiptWords = (r: MessageReceipt) =>
  r.state === "read"
    ? r.readAt === null
      ? tClient("receipt.read")
      : tClient("receipt.readAt", { time: timeLabel(r.readAt) })
    : r.state === "delivered"
      ? r.deliveredAt === null
        ? tClient("receipt.delivered")
        : tClient("receipt.deliveredAt", { time: timeLabel(r.deliveredAt) })
      : tClient("receipt.notDelivered")

/** The first item of my message's menu: a room counts readers from the store; a chat says the other member's state. */
export const readByLabel = (store: Store, m: Message, list: ReadonlyArray<MessageReceipt> | null) => {
  const conv = store.conversations[m.conversationId]
  if (conv?.conversation.kind === "room")
    return tClient("receipt.readCount", { count: conv.receipts.filter((r) => r.readSeq >= m.seq).length })
  if (list === null) return tClient("common.loading")
  return !list[0] || list[0].state === "sent" ? tClient("receipt.sent") : receiptWords(list[0])
}

/** Older pages an app loads on open to reach the first unread message. */
export const UNREAD_PAGES = 3

export const newMessagesLabel = (n: number) => tClient("receipt.newMessages", { count: n })

/** A conversation and its newest page, loaded or preloaded; the page wins on overlap. Older pages already loaded stay when
 *  it reaches them: past a hole, what is missing could never load. What says the same as before stays the same: each visit
 *  loads the page again, and mostly nothing has happened. */
export const withLoaded = (
  store: Store,
  conversationId: string,
  view: ConversationView,
  messages: ReadonlyArray<Message>,
): Store => {
  const known = store.messages[conversationId] ?? []
  const first = messages[0]?.seq ?? 0
  const loaded = (known.at(-1)?.seq ?? 0) >= first ? known.filter((m) => m.seq < (first || Infinity)) : []
  const before = new Map(known.map((m) => [m.id, m]))
  const list = [...loaded, ...messages.map((m) => kept(before.get(m.id), m))]
  const same = list.length === known.length && list.every((m, i) => m === known[i]) && conversationId in store.messages
  const now = kept(store.conversations[conversationId], view)
  const seen = now === store.conversations[conversationId]
  if (same && seen) return store
  return {
    ...store,
    conversations: seen ? store.conversations : { ...store.conversations, [conversationId]: now },
    messages: same ? store.messages : { ...store.messages, [conversationId]: list },
  }
}
