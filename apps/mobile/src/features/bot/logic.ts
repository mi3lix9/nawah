// Pure rules for a Bot chat's threads (web: `features/bot/mode.ts`). The views are `threads.tsx`.
import { sameId, type Store } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { threadName } from "../conversation/logic.ts"

/** Whether a Bot chat keeps its talk in threads (every chat but a "single" Bot's). */
export const botThreads = (store: Store, conversationId: string) => {
  const view = store.conversations[conversationId]
  return view?.conversation.kind === "bot-chat" && view.members.bots[0]?.bot.chatMode !== "single"
}

/**
 * A Bot chat's threads, newest activity first: the server's open threads, plus my top-level messages the Bot hasn't
 * answered yet (queued, or its computer is off), which are threads-to-be. A Bot's threads are never closed, so none
 * are listed closed. `query` matches the thread's name.
 */
export const botThreadRows = (store: Store, conversationId: string, query = ""): ReadonlyArray<Message> => {
  const q = query.trim().toLowerCase()
  const listed = (store.threadLists[conversationId] ?? []).filter((m) => m.threadClosedAt === null)
  const ids = new Set(listed.map((m) => m.id))
  const waiting = (store.messages[conversationId] ?? []).filter(
    (m) =>
      m.threadRootId === null &&
      m.replyCount === 0 &&
      m.kind === "text" &&
      !ids.has(m.id) &&
      sameId(m.authorId, store.me?.person.id),
  )
  const at = (m: Message) => m.lastReplyAt ?? m.createdAt
  return [...listed, ...waiting]
    .filter((m) => m.deletedAt === null && (q === "" || threadName(m, "").toLowerCase().includes(q)))
    .sort((a, b) => at(b) - at(a))
}
