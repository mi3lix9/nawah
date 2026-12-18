// Port of apps/web/src/features/bot/mode.ts: a Bot chat's mode, and its threads as the threads-mode list shows them.
import { sameId, type Store } from "@nawah/client"
import type { BotWithStatus, ChatMode, Message as ChatMessage } from "@nawah/contracts"
import { threadName } from "../../app/select.ts"
import { threadsOf } from "../thread/actions.ts"

/** The Bot of a bot-chat; my own list first, since it is refreshed when I change a Bot's settings. */
export const botOfChat = (store: Store, conversationId: string): BotWithStatus | undefined => {
  const view = store.conversations[conversationId]
  if (view?.conversation.kind !== "bot-chat") return undefined
  const member = view.members.bots[0]
  return store.bots.find((b) => sameId(b.bot.id, member?.bot.id)) ?? member
}

/** A bot-chat's mode ("threads" until its Bot is known); null for any other conversation. */
export const chatModeOf = (store: Store, conversationId: string): ChatMode | null =>
  store.conversations[conversationId]?.conversation.kind === "bot-chat"
    ? (botOfChat(store, conversationId)?.bot.chatMode ?? "threads")
    : null

/** A threads-mode Bot chat: its threads pane and the Bot page show instead of the plain conversation. */
export const isBotThreads = (store: Store, conversationId: string | null) =>
  conversationId !== null && chatModeOf(store, conversationId) === "threads"

export type ThreadState = "working" | "needs-you" | "waiting" | null

/**
 * A threads-mode Bot chat's threads, newest activity first: the server's thread list, plus my top-level messages the
 * Bot hasn't answered yet (queued, or its computer is off), which are threads-to-be. A Bot's threads can't be closed.
 */
export const botThreadRows = (
  store: Store,
  conversationId: string,
  query = "",
): Array<{ readonly root: ChatMessage; readonly state: ThreadState }> => {
  const listed = threadsOf(store, conversationId, false, query)
  const ids = new Set(listed.map((m) => m.id))
  const q = query.trim().toLowerCase()
  const waiting = (store.messages[conversationId] ?? []).filter(
    (m) =>
      m.threadRootId === null &&
      m.replyCount === 0 &&
      m.kind === "text" &&
      m.deletedAt === null &&
      !ids.has(m.id) &&
      sameId(m.authorId, store.me?.person.id) &&
      (q === "" || threadName(m).toLowerCase().includes(q)),
  )
  const at = (m: ChatMessage) => m.lastReplyAt ?? m.createdAt
  return [...listed, ...waiting]
    .sort((a, b) => at(b) - at(a))
    .map((root) => ({ root, state: store.botThreads[root.id] ?? (root.replyCount === 0 ? "waiting" : null) }))
}
