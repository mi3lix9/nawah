// A conversation's new messages, and marking it as read. Loading never marks anything: only `markRead` does.
import { applyGroupGet, type CatchUpItem, markConversationRead, pagesOfItem, withLoaded } from "@nawah/client"
import type { Session } from "../../session/session.ts"
import { loadApprovals, PAGE } from "../conversation/pages.ts"

export const loadGroup = (session: Session, groupId: string) =>
  session
    .call("groups.get", { groupId: groupId as never })
    .then((view) => session.update((s) => applyGroupGet(s, view)))

/** A conversation and its newest messages, as opening it loads them. */
export const loadPage = (session: Session, conversationId: string) =>
  Promise.all([
    session.call("conversations.get", { conversationId: conversationId as never }),
    session.call("messages.list", { conversationId: conversationId as never, beforeSeq: null, limit: PAGE }),
  ]).then(([view, messages]) => {
    session.update((s) => withLoaded(s, conversationId, view, messages))
    loadApprovals(session, messages)
  })

/** Read up to `seq`, on the server and then here: what it didn't take stays unread. */
export const markRead = (session: Session, conversationId: string, seq: number) =>
  session
    .call("conversations.markRead", { conversationId: conversationId as never, seq })
    .then(() => session.update((s) => markConversationRead(s, conversationId, seq)))

/** The Groups of these circles whose Rooms aren't known. */
export const unloaded = (items: ReadonlyArray<CatchUpItem>) =>
  items.flatMap((i) => (pagesOfItem(i) === null && i.kind === "group" ? [i.row.group.id as string] : []))
