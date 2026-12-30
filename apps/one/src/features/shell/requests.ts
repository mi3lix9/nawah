// Chat requests: people I don't know who asked to chat. They wait in a place of their own, not among my chats, until I
// answer. One I sent stays where it is. Pure.
import {
  channelMuted,
  chatsUnread,
  chatsChannelRows,
  homeRowActivity,
  perStore,
  sameId,
  type Store,
} from "@nawah/client"
import type { HomeRow } from "@nawah/contracts"

export type RequestRow = Extract<HomeRow, { readonly type: "conversation" }>

/** Whether this row waits for my answer. */
export const asksMe = (store: Store, row: HomeRow): row is RequestRow =>
  row.type === "conversation" &&
  row.conversation.request !== null &&
  sameId(row.conversation.request.to, store.me?.person.id)

/** Those who wait for me, newest first. */
export const requestsOf = (store: Store): ReadonlyArray<RequestRow> =>
  store.home.filter((r): r is RequestRow => asksMe(store, r)).sort((a, b) => homeRowActivity(b) - homeRowActivity(a))

/** My chats, without those who only ask. */
export const withoutRequests = perStore((store) =>
  store.home.some((r) => asksMe(store, r)) ? { ...store, home: store.home.filter((r) => !asksMe(store, r)) } : store,
)

/** The badge of the Chats tab: chats and Channels that call for me, and everyone who waits for my answer, read or not. */
export const chatsBadge = (store: Store, now: number): number =>
  chatsUnread(withoutRequests(store), now) +
  requestsOf(store).length +
  chatsChannelRows(store, null, now).filter((r) => r.unreadPosts > 0 && !channelMuted(r, now)).length

/** Accepted: it is a chat like the others. */
export const acceptedHere = (store: Store, conversationId: string): Store => ({
  ...store,
  home: store.home.map((r) =>
    r.type === "conversation" && r.conversation.id === conversationId
      ? { ...r, conversation: { ...r.conversation, request: null } }
      : r,
  ),
})

export const withoutChat = (store: Store, conversationId: string): Store => ({
  ...store,
  home: store.home.filter((r) => r.type !== "conversation" || r.conversation.id !== conversationId),
})
