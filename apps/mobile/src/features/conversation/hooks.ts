import {
  applyLive,
  lastActiveRoot,
  markConversationRead,
  unknownApprovals,
  uploadMetaOf,
  withLoaded,
} from "@nawah/client"
import type { Answers, ApprovalDecision, MediaRef, Message, NewContent } from "@nawah/contracts"
import { router, useFocusEffect } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { PAGE, type Session } from "../../bridge/session.ts"
import { toastError } from "../../components/toast.tsx"
import { pendingStore, newClientId } from "./local.ts"
import { botThreads } from "../bot/logic.ts"
import { t } from "../../i18n/index.ts"

import { findMessage, type Picked, opensThread, unreadSettled, withOlder, withThread } from "./logic.ts"

/** Loads approvals that cards point at but I haven't got (decided ones, after a reload). Owner only. */
const loadApprovals = (session: Session, messages: ReadonlyArray<Message>) => {
  const ids = unknownApprovals(session.getState().store, messages)
  for (const id of ids) {
    session.call("approvals.get", { approvalId: id as never }).then(
      (a) => session.update((s) => ({ ...s, approvals: { [a.id]: a, ...s.approvals } })),
      () => {}, // only the owner may read one; the card stays neutral
    )
  }
}

/**
 * One conversation on screen: shows what's preloaded at once, loads it (again after every reconnect), pages
 * back to the first unread message (at most 3 pages), marks it read while it is open, and tells the session it
 * is open so its live messages aren't unread.
 */
export const useConversation = (conversationId: string) => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const [missing, setMissing] = useState(false)
  const [hasOlder, setHasOlder] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  /** `lastReadSeq` when the conversation opened (preloaded or loaded): the "N new messages" divider sits after it. */
  const [readSeq, setReadSeq] = useState<number | null>(
    () => session.getState().store.conversations[conversationId]?.lastReadSeq ?? null,
  )
  /** The newest seq when it opened (raised by each load, for messages missed offline); later ones aren't new. */
  const [until, setUntil] = useState<number | null>(
    () => session.getState().store.messages[conversationId]?.at(-1)?.seq ?? null,
  )
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (connection !== "online") return
    let live = true
    Promise.all([
      session.call("conversations.get", { conversationId: conversationId as never }),
      session.call("messages.list", { conversationId: conversationId as never, beforeSeq: null, limit: PAGE }),
    ]).then(
      ([view, messages]) => {
        if (!live) return
        setReadSeq((r) => r ?? view.lastReadSeq)
        setUntil((u) => Math.max(u ?? 0, messages.at(-1)?.seq ?? 0))
        setHasOlder(messages.length === PAGE)
        setLoaded(true)
        session.update((s) => withLoaded(s, conversationId, view, messages))
        loadApprovals(session, messages)
      },
      (e: Error) => {
        if (!live) return
        if (e.message.startsWith("Not found") || e.message.includes("not a member")) setMissing(true)
        else toastError(e)
      },
    )
    return () => void (live = false)
  }, [session, conversationId, connection])

  useFocusEffect(
    useCallback(() => {
      session.setOpenConversation(conversationId)
      return () => session.setOpenConversation(null)
    }, [session, conversationId]),
  )

  // Read while open: the newest message, once it's here.
  const list = store.messages[conversationId]
  const last = list?.at(-1)?.seq ?? 0
  const known = store.conversations[conversationId]?.lastReadSeq ?? 0
  const unreadRow = store.home.some(
    (r) =>
      (r.type === "conversation" && r.conversation.id === conversationId && r.unread) ||
      (r.type === "group" && r.singleRoomConversationId === conversationId && r.unreadRooms > 0),
  )
  useEffect(() => {
    if (!list || (last <= known && !unreadRow)) return
    session.update((s) => markConversationRead(s, conversationId, last))
    session.call("conversations.markRead", { conversationId: conversationId as never, seq: last }).catch(() => {})
  }, [session, conversationId, list, last, known, unreadRow])

  const loadOlder = () => {
    const first = list?.[0]
    if (!first || !hasOlder || loadingOlder) return
    setLoadingOlder(true)
    session
      .call("messages.list", { conversationId: conversationId as never, beforeSeq: first.seq, limit: PAGE })
      .then((older) => {
        setHasOlder(older.length === PAGE)
        session.update((s) => withOlder(s, conversationId, older))
        loadApprovals(session, older)
      }, toastError)
      .finally(() => setLoadingOlder(false))
  }

  // Open at the first unread message: page back until it's loaded, at most UNREAD_PAGES pages; then scroll.
  const unreadPages = useRef(0)
  const settled =
    !!list &&
    readSeq !== null &&
    unreadSettled(list, readSeq, { loaded, hasOlder, loadingOlder, pages: unreadPages.current })
  useEffect(() => {
    if (!list || readSeq === null || settled || !loaded || loadingOlder) return
    unreadPages.current++
    loadOlder()
  })

  return {
    view: store.conversations[conversationId],
    list,
    missing,
    readSeq,
    until,
    settled,
    hasOlder,
    loadingOlder,
    loadOlder,
  }
}

/** One thread on screen: the root and its replies, loaded again after every reconnect. */
export const useThread = (rootId: string) => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const [loadedRoot, setLoadedRoot] = useState<Message | null>(null)
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    if (connection !== "online") return
    let live = true
    session.call("threads.list", { rootMessageId: rootId as never, beforeSeq: null, limit: 100 }).then(
      ({ root, replies }) => {
        if (!live) return
        setLoadedRoot(root)
        session.update((s) => withThread(s, root, replies))
        loadApprovals(session, replies)
      },
      (e: Error) => (live && e.message.startsWith("Not found") ? setMissing(true) : toastError(e)),
    )
    return () => void (live = false)
  }, [session, rootId, connection])
  // The chat's copy is live; the loaded one stands in when the chat isn't loaded.
  const root = findMessage(store, rootId) ?? loadedRoot ?? undefined
  return { root, replies: store.threads[rootId], missing }
}

export const threadHref = (rootId: string) => `/t/${rootId}` as const

/**
 * Opening a threads Bot chat opens its last active thread, once per visit (per `conversationId`); other chats do
 * nothing. `open` defaults to pushing the thread screen; a pane can show it in place instead.
 */
export const useOpenLastThread = (
  conversationId: string,
  open: (rootId: string) => void = (rootId) => router.push(threadHref(rootId)),
  enabled = true,
) => {
  const { store } = useSessionState()
  const threads = botThreads(store, conversationId)
  const list = store.messages[conversationId]
  const opened = useRef<string | null>(null)
  useEffect(() => {
    if (!enabled || opened.current === conversationId || !threads || !list) return
    opened.current = conversationId
    const root = lastActiveRoot(list)
    if (root) open(root.id)
  }, [conversationId, threads, list])
}

/**
 * A picked file (file:// or content://) as React Native's own Blob, kept in its native blob store: XHR uploads it from
 * there with progress, and nothing passes through JS as base64 (`fetch().blob()` does).
 */
const fileBlob = (uri: string) =>
  new Promise<Blob>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.responseType = "blob"
    xhr.onload = () => resolve(xhr.response as Blob)
    xhr.onerror = () => reject(new Error(t("content.cantRead")))
    xhr.open("GET", uri)
    xhr.send()
  })

/** Sending, editing, reacting, deciding and stopping: the web's Commands, as promises. */
export const useActions = () => {
  const session = useSession()
  const send = (p: {
    clientId?: string
    conversationId: string
    body: string
    threadRootId: string | null
    alsoSentToRoom: boolean
    replyToId?: string | null
    content?: NewContent | null
    files?: ReadonlyArray<Picked>
  }) => {
    const clientId = p.clientId ?? newClientId()
    const files = p.files ?? []
    pendingStore.add({ ...p, clientId, failed: false, at: Date.now(), ...(files.length > 0 && { progress: 0 }) })
    // Files go up one by one (progress is their share), then the message names them.
    const upload = async (): Promise<NewContent | null> => {
      if (files.length === 0) return p.content ?? null
      const items: Array<MediaRef> = []
      for (const [i, f] of files.entries()) {
        const blob = await fileBlob(f.uri)
        const media = await session.upload(
          blob.type ? blob : new Blob([blob], { type: f.mime }),
          uploadMetaOf(f),
          (share) => pendingStore.setProgress(clientId, (i + share) / files.length),
        )
        items.push({ _tag: "upload", mediaId: media.id })
      }
      return { _tag: "media", items }
    }
    return upload()
      .then((content) =>
        session.call("messages.send", {
          clientId,
          conversationId: p.conversationId as never,
          body: p.body,
          content,
          threadRootId: p.threadRootId as never,
          alsoSentToRoom: p.alsoSentToRoom,
          replyToId: (p.replyToId ?? null) as never,
        }),
      )
      .then(
        (message) => {
          pendingStore.remove(clientId)
          session.update((s) =>
            applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: message.conversationId }),
          )
          // A Bot answers in a thread under my message: open it so the reply streams in view.
          if (opensThread(session.getState().store, message)) {
            session.update((s) => ({ ...s, threads: { [message.id]: [], ...s.threads } }))
            router.push(threadHref(message.id))
          }
        },
        (e) => {
          pendingStore.setFailed(clientId, true)
          toastError(e)
        },
      )
  }
  const upsert = (message: Message) =>
    session.update((s) =>
      applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: message.conversationId }),
    )
  return {
    send,
    upsert,
    retry: (clientId: string) => {
      const p = pendingStore.get(clientId)
      if (p) void send(p)
    },
    edit: (messageId: string, body: string) =>
      session.call("messages.edit", { messageId: messageId as never, body }).then(upsert),
    /** True once deleted; false after toasting the error. */
    remove: (messageId: string) =>
      session.call("messages.delete", { messageId: messageId as never }).then(
        () => true,
        (e) => (toastError(e), false),
      ),
    /** True once the vote is in; false after toasting the error. */
    vote: (messageId: string, optionIds: ReadonlyArray<string>) =>
      session.call("polls.vote", { messageId: messageId as never, optionIds: optionIds as never }).then(
        (m) => {
          upsert(m)
          return true
        },
        (e) => (toastError(e), false),
      ),
    closePoll: (messageId: string) =>
      session.call("polls.close", { messageId: messageId as never }).then(upsert, toastError),
    markTodo: (messageId: string, itemId: string, done: boolean) =>
      session.call("todos.mark", { messageId: messageId as never, itemId, done }).then(upsert, toastError),
    react: (messageId: string, emoji: string, on: boolean) =>
      session.call("messages.react", { messageId: messageId as never, emoji, on }).then(upsert, toastError),
    decide: (approvalId: string, decision: ApprovalDecision) =>
      session
        .call("approvals.decide", { approvalId: approvalId as never, decision })
        .then((a) => session.update((s) => ({ ...s, approvals: { ...s.approvals, [a.id]: a } })), toastError),
    answer: (approvalId: string, answers: Answers) =>
      session
        .call("approvals.answer", { approvalId: approvalId as never, answers })
        .then((a) => session.update((s) => ({ ...s, approvals: { ...s.approvals, [a.id]: a } })), toastError),
    stop: (botId: string, turnId: string) =>
      session.call("bots.stop", { botId: botId as never, turnId: turnId as never }).catch(toastError),
    /** `threadRootId`: typing in that thread, not the main flow. */
    typing: (conversationId: string, threadRootId: string | null) =>
      session
        .call("conversations.typing", { conversationId: conversationId as never, threadRootId: threadRootId as never })
        .catch(() => {}),
  }
}
