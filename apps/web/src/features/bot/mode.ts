// A Bot chat's mode, and its threads as the threads-mode list shows them. Pure: used by App and the views.
import type { BotWithStatus, ChatMode, Message as ChatMessage } from "@nawah/contracts"
import { sameId } from "@nawah/client"
import type { Model } from "../../app/model.ts"
import { threadName } from "../../app/select.ts"
import { threadsOf } from "../thread/update.ts"

/** The Bot of a bot-chat; my own list first, since it is refreshed when I change a Bot's settings. */
export const botOfChat = (model: Model, conversationId: string): BotWithStatus | undefined => {
  const view = model.store.conversations[conversationId]
  if (view?.conversation.kind !== "bot-chat") return undefined
  const member = view.members.bots[0]
  return model.store.bots.find((b) => sameId(b.bot.id, member?.bot.id)) ?? member
}

/** A bot-chat's mode ("threads" until its Bot is known); null for any other conversation. */
export const chatModeOf = (model: Model, conversationId: string): ChatMode | null =>
  model.store.conversations[conversationId]?.conversation.kind === "bot-chat"
    ? (botOfChat(model, conversationId)?.bot.chatMode ?? "threads")
    : null

export type ThreadState = "working" | "needs-you" | "waiting" | null

/**
 * A threads-mode Bot chat's threads, newest activity first: the server's thread list, plus my top-level messages the
 * Bot hasn't answered yet (queued, or its computer is off), which are threads-to-be. Closed ones only on the Closed tab.
 */
export const botThreadRows = (
  model: Model,
  conversationId: string,
  closed: boolean,
  query = "",
): Array<{ readonly root: ChatMessage; readonly state: ThreadState }> => {
  const listed = threadsOf(model, conversationId, closed, query)
  const ids = new Set(listed.map((m) => m.id))
  const q = query.trim().toLowerCase()
  const waiting = closed
    ? []
    : (model.store.messages[conversationId] ?? []).filter(
        (m) =>
          m.threadRootId === null &&
          m.replyCount === 0 &&
          m.kind === "text" &&
          m.deletedAt === null &&
          !ids.has(m.id) &&
          sameId(m.authorId, model.store.me?.person.id) &&
          (q === "" || threadName(m).toLowerCase().includes(q)),
      )
  const at = (m: ChatMessage) => m.lastReplyAt ?? m.createdAt
  return [...listed, ...waiting]
    .sort((a, b) => at(b) - at(a))
    .map((root) => ({
      root,
      state: model.store.botThreads[root.id] ?? (root.replyCount === 0 ? "waiting" : null),
    }))
}
