import type { Message as ChatMessage } from "@nawah/contracts"
import { can, myConversationPermissions, sameId } from "@nawah/client"
import type { Model } from "../../app/model.ts"
import { threadName } from "../../app/select.ts"

/** Open threads shown under a Room in the rooms sidebar; the rest are behind "N more". */
export const SIDEBAR_THREADS = 5
/** The sidebar's page per Room: enough to say "N more" exactly up to 20. */
export const SIDEBAR_LOAD = SIDEBAR_THREADS + 21
/** One page of the header's Threads list (the server's cap). */
export const THREADS_PAGE = 100

/** A conversation's threads, newest reply first: open ones, or closed ones; filtered by the search. */
export const threadsOf = (model: Model, conversationId: string, closed: boolean, query = ""): Array<ChatMessage> => {
  const q = query.trim().toLowerCase()
  return (model.store.threadLists[conversationId] ?? []).filter(
    (m) => (m.threadClosedAt !== null) === closed && (q === "" || threadName(m).toLowerCase().includes(q)),
  )
}

/** The thread's starter or a member with ManageThreads in the room may close, reopen and delete it (server: ThreadService). */
export const canModerateThread = (model: Model, root: ChatMessage): boolean => {
  if (sameId(root.authorId, model.store.me?.person.id)) return true
  const set = myConversationPermissions(model.store, root.conversationId)
  return set !== null && can(set, "ManageThreads")
}
