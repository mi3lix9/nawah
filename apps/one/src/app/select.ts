// Derived data the web keeps in apps/web/src/app/select.ts that @nawah/client doesn't have. Pure.
import { messageText, type Store } from "@nawah/client"
import type { HomeRow, Message as ChatMessage, PersonWithStatus } from "@nawah/contracts"

export type ListKind = "all" | "unread" | "mentions" | "people" | "groups" | "bots"
export const LIST_KINDS: ReadonlyArray<ListKind> = ["all", "unread", "mentions", "people", "groups", "bots"]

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
  }
}

/** My status, live events first. */
export const myStatus = (store: Store, me: PersonWithStatus) => store.presence[me.person.id] ?? me.status

/** A custom status as one line: "🗓️ In a meeting". */
export const customWords = (c: { readonly emoji?: string | undefined; readonly text?: string | undefined }) =>
  `${c.emoji ?? ""} ${c.text ?? ""}`.trim()

/** A thread's name: its title, else the root's first line. */
export const threadName = (root: ChatMessage) => root.threadTitle ?? messageText(root).trim().split("\n")[0]!.trim()
