// What threads do, from apps/web/src/app/App.ts + commands.ts (OpenThread, LoadThreads, Follow, Close, Rename,
// Delete, MarkThreadRead) and apps/web/src/features/thread/update.ts.
import {
  applyLive,
  groupOfConversation,
  loadThreadList,
  markThreadReadLocal,
  type MuteFor,
  muteUntil,
  sameId,
  setThreadMuted,
  setThreadSubscribed,
  type Store,
  unknownApprovals,
  upsertMessage,
  can,
  myConversationPermissions,
} from "@nawah/client"
import type { Approval, Bot, Message as ChatMessage } from "@nawah/contracts"
import { conversationHref, navigate, openThread, roomHref, withSide } from "../../app/nav.ts"
import { getUi, openSheet, setUi } from "../../app/ui.ts"
import { threadName } from "../../app/select.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { useToast } from "../../ui/index.ts"
import { isBotThreads } from "../bot/mode.ts"
import { botPlace } from "../bot/place.ts"
import { loadApprovals } from "../conversation/load.ts"
import { reloadGroup } from "../group/data.ts"

/** One page of the header's Threads list (the server's cap). */
export const THREADS_PAGE = 100

/** A conversation's threads, newest reply first: open ones, or closed ones; filtered by the search. */
export const threadsOf = (store: Store, conversationId: string, closed: boolean, query = ""): Array<ChatMessage> => {
  const q = query.trim().toLowerCase()
  return (store.threadLists[conversationId] ?? []).filter(
    (m) => (m.threadClosedAt !== null) === closed && (q === "" || threadName(m).toLowerCase().includes(q)),
  )
}

/** The thread's starter or a Group owner/admin may close, reopen and delete it (server: ThreadService). */
export const canModerateThread = (store: Store, root: ChatMessage): boolean => {
  if (sameId(root.authorId, store.me?.person.id)) return true
  const set = myConversationPermissions(store, root.conversationId)
  return set !== null && can(set, "ManageThreads")
}

/** A root message by id, wherever it's loaded (a main flow or a threads list). */
export const findRoot = (store: Store, rootId: string): ChatMessage | undefined =>
  Object.values(store.messages)
    .flat()
    .find((m) => m.id === rootId) ??
  Object.values(store.threadLists)
    .flat()
    .find((m) => m.id === rootId) ??
  // A channel post opened from the Feed.
  Object.values(store.feed)
    .flat()
    .find((m) => m.id === rootId)

/** Loads a thread's root and replies into the store; live replies that arrived meanwhile stay. */
export const loadThread = (session: Session, rootId: string) =>
  session
    .call("threads.list", { rootMessageId: rootId as never, beforeSeq: null, limit: 100 })
    .then(({ root, replies, subscribed, mutedUntil }) => {
      session.update((s) => {
        const live = (s.threads[root.id] ?? []).filter((m) => !replies.some((r) => r.id === m.id))
        return setThreadMuted(
          setThreadSubscribed(
            {
              ...s,
              threads: { ...s.threads, [root.id]: live.reduce(upsertMessage, replies) },
              messages: s.messages[root.conversationId]
                ? { ...s.messages, [root.conversationId]: upsertMessage(s.messages[root.conversationId]!, root) }
                : s.messages,
            },
            root.id,
            subscribed,
          ),
          root.id,
          mutedUntil,
        )
      })
      if (unknownApprovals(session.getState().store, replies).length) loadApprovals(session, replies)
    })

/** A conversation's open or closed threads, into its threads list. */
export const loadThreads = (session: Session, conversationId: string, closed: boolean, limit = THREADS_PAGE) =>
  session
    .call("threads.inConversation", {
      conversationId: conversationId as never,
      closed,
      subscribed: false,
      before: null,
      limit,
    })
    .then((page) => session.update((s) => loadThreadList(s, conversationId, page)))

/**
 * Goes to an Approval's card: in the conversation it was asked in, or, when its owner isn't there, in their own place
 * with the Bot (`cards.ts` on the server). The newest Threads are read until it is found; false: it isn't.
 */
export const openApproval = async (session: Session, bot: Bot, approval: Approval): Promise<boolean> => {
  const find = () => {
    const { messages, threads } = session.getState().store
    return [...Object.values(messages), ...Object.values(threads)].flat().find((m) => m.ref === approval.id)
  }
  const look = async (conversationId: string) => {
    await loadThreads(session, conversationId, false)
    for (const root of threadsOf(session.getState().store, conversationId, false).slice(0, 10)) {
      if (find()) return
      await loadThread(session, root.id)
    }
  }
  if (!find()) await look(approval.conversationId).catch(() => {})
  if (!find()) await look(await botPlace(session, bot))
  const card = find()
  if (!card) return false
  openSheet(null)
  if (approval.groupId && !session.getState().store.groups[approval.groupId])
    await reloadGroup(session, approval.groupId)
  const room = groupOfConversation(session.getState().store, card.conversationId)
  const path = room ? roomHref(room.view.group.id, room.room.room.id) : conversationHref(card.conversationId)
  await navigate(withSide(path, card.threadRootId ? { _tag: "thread", rootId: card.threadRootId, pins: false } : null))
  return true
}

/** Marks a thread read here, and on the server (fire and forget: a failed mark only leaves it bold). */
export const markThreadRead = (session: Session, rootId: string) => {
  session.update((s) => markThreadReadLocal(s, rootId))
  session.call("threads.markRead", { rootMessageId: rootId as never }).catch(() => {})
}

export const useThreadActions = () => {
  const session = useSession()
  const toast = useToast()
  const fail = (e: Error) => toast(e.message)
  const upsert = (message: ChatMessage) =>
    session.update((s) =>
      applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: message.conversationId }),
    )
  return {
    follow: (rootId: string, on: boolean) =>
      session
        .call("threads.subscribe", { rootMessageId: rootId as never, on })
        .then(() => session.update((s) => setThreadSubscribed(s, rootId, on)), fail),
    /** Mutes one Thread, or with null lets it be heard again: at once, and back when the server says no. */
    mute: (rootId: string, choice: MuteFor | null) => {
      const until = choice === null ? null : muteUntil(choice, Date.now())
      const before = session.getState().store.threadMuted[rootId] ?? null
      session.update((s) => setThreadMuted(s, rootId, until))
      return session.call("chats.mute", { chat: { _tag: "Thread", id: rootId as never }, until }).then(
        () => toast(t(until === null ? "talk.threadUnmuted" : "talk.threadMuted")),
        (e: Error) => {
          session.update((s) => setThreadMuted(s, rootId, before))
          fail(e)
        },
      )
    },
    setClosed: (rootId: string, closed: boolean) =>
      session.call(closed ? "threads.close" : "threads.reopen", { rootMessageId: rootId as never }).then(upsert, fail),
    /** Opens the rename field in the thread's header (opening the thread first). */
    startRename: (root: ChatMessage) => {
      const page = isBotThreads(session.getState().store, root.conversationId)
      setUi({ threadRename: threadName(root), botDrawer: false, ...(page ? { threadRootId: root.id } : {}) })
      if (!page && getUi().threadRootId !== root.id) openThread(root.id)
    },
    submitRename: (rootId: string) => {
      const title = getUi().threadRename?.trim() ?? ""
      if (title.length > 120) return
      setUi({ threadRename: null })
      session.call("threads.rename", { rootMessageId: rootId as never, title: title || null }).then(upsert, fail)
    },
    askDelete: (rootId: string) => openSheet({ _tag: "DeleteThread", rootId }),
    confirmDelete: (rootId: string) => {
      openSheet(null)
      session.call("threads.delete", { rootMessageId: rootId as never }).then(() => {
        if (getUi().threadRootId !== rootId) return
        // A Bot chat's page goes back to its start; elsewhere the side pane closes.
        setUi({ threadRootId: null, threadRename: null })
        openThread(null)
      }, fail)
    },
    markRead: (rootId: string) => markThreadRead(session, rootId),
    loadThreads: (conversationId: string, closed: boolean) => loadThreads(session, conversationId, closed).catch(fail),
    /** "Thread" when a root has no name of its own. */
    name: (root: ChatMessage) => threadName(root) || t("title.thread"),
  }
}
