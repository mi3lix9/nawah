// Derived data the web keeps in apps/web/src/app/select.ts that @nawah/client doesn't have. Pure.
import { isPromptTitle, messageText, shownText, type Store } from "@nawah/client"
import type { ChannelRow, HomeRow, Message as ChatMessage, PersonWithStatus } from "@nawah/contracts"

export type ListKind = "all" | "unread" | "mentions" | "people" | "groups" | "bots" | "channels"
export const LIST_KINDS: ReadonlyArray<ListKind> = ["all", "unread", "mentions", "people", "groups", "bots", "channels"]

/** Whether a home row belongs under the chosen filter. */
export const ofKind = (row: HomeRow, kind: ListKind) => {
  const c = row.type === "conversation" ? row.conversation : null
  switch (kind) {
    case "all":
      return true
    case "unread":
      return row.type === "group" ? row.unreadRooms > 0 : row.unread
    case "mentions":
      return row.mentioned
    case "people":
      return c?.kind === "chat"
    case "groups":
      return c === null || c.kind === "room"
    case "bots":
      return c?.kind === "bot-chat"
    case "channels":
      return false
  }
}

/** Whether a channel row (in Chats) belongs under the chosen filter. */
export const channelOfKind = (row: ChannelRow, kind: ListKind) =>
  kind === "all" || kind === "channels" || (kind === "unread" && row.unreadPosts > 0)

/** My status, live events first. */
export const myStatus = (store: Store, me: PersonWithStatus) => store.presence[me.person.id] ?? me.status

/** A custom status as one line: "🗓️ In a meeting". */
export const customWords = (c: { readonly emoji?: string | undefined; readonly text?: string | undefined }) =>
  `${c.emoji ?? ""} ${c.text ?? ""}`.trim()

/** A thread's name: its title, else the root's first line. With `store`, never the words of someone I blocked. */
export const threadName = (root: ChatMessage, store?: Store) =>
  (root.threadTitle !== null && isPromptTitle(root) ? null : root.threadTitle) ??
  (store ? shownText(store, root) : messageText(root))
    .trim()
    .split("\n")[0]!
    .replace(/\*\*|__|`/g, "")
    .trim()
