// What an open conversation does: load it, keep it read while it's open, and remember where "N new messages" starts.
import {
  type ConversationView,
  leaveAskBox,
  makeReadMarker,
  markConversationRead,
  needsOlder,
  streamingKey,
  UNREAD_PAGES,
  withLoaded,
} from "@nawah/client"
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react"
import { replace, roomHref, sameSide, useAppRoute } from "../../app/nav.ts"
import { getUi, setUi } from "../../app/ui.ts"
import { OnScreen, useVisible } from "../../app/visible.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { loadPrivate } from "../summaries/data.ts"
import { readTo, shownMessages } from "./onScreen.ts"
import { loadThread } from "../thread/load.ts"
import { loadApprovals, loadOlder, PAGE } from "./pages.ts"
import { scrollToUnread } from "./reveal.ts"

/** This long after opening, the list may still go back to the first unread message. */
const SETTLING = 2000

/** The read mark as it was when I opened the conversation, for the "N new messages" divider. */
export interface Unread {
  readonly seq: number
  /** The newest seq loaded when I opened it; later messages don't count as new. */
  readonly until: number
}

export interface OpenConversation {
  readonly unread: Unread | null
  /** The messages are here, back to the first unread one: the list can open where it will stay. */
  readonly ready: boolean
  /** They didn't load. */
  readonly failed: boolean
  readonly retry: () => void
  /** What it was, when it went away while it was open: a request taken back, a Room I lost. */
  readonly gone: ConversationView | null
  /** The newest message on screen now (its `seq`): it is read up to there. */
  readonly onSeen: (seq: number | null) => void
}

/**
 * Opens `conversationId`: loads it (every visit, so a reconnect or a stale cache heals), tells the session it's on
 * screen, marks it read as its messages come on screen and as Bot replies there finish, and remembers the unread mark as
 * it was when opened. A Room opened by its conversation id moves to its Room URL; an id I can't see shows Not found.
 * `whole`: what shows it isn't its list of messages (a forum's Posts), so it is read once it is shown.
 */
/**
 * An Approval that waits for me may be in a Thread, and its count says so only once the Thread is here (C15): nothing else
 * tells which Thread. While one of my Approvals waits in this conversation and isn't in what is loaded, the newest Threads
 * are asked. Another owner's Approvals aren't here before their message is: then it is the Bot's status that says one
 * waits. It follows the store: both often come after the messages.
 */
const useWaitingThreads = (conversationId: string) => {
  const session = useSession()
  const { store } = useSessionState()
  const flow = store.messages[conversationId]
  const elsewhere =
    flow !== undefined &&
    (Object.values(store.approvals).some(
      (a) => a.state === "pending" && a.conversationId === conversationId && !flow.some((m) => m.ref === a.id),
    ) ||
      (store.conversations[conversationId]?.members.bots ?? []).some(
        (b) => (store.botStatus[b.bot.id] ?? b.status).state === "needs-you",
      ))
  useEffect(() => {
    if (!elsewhere) return
    const roots = (session.getState().store.messages[conversationId] ?? []).filter((m) => m.replyCount > 0)
    for (const root of roots.slice(-ASKED)) void loadThread(session, root.id).catch(() => {})
  }, [session, conversationId, elsewhere])
}
const ASKED = 8

export const useOpenConversation = (conversationId: string, whole = false): OpenConversation => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const online = connection === "online"
  const route = useAppRoute()
  // What is here already is there from the first draw, which can take its time; known only after it, all of the messages would
  // be drawn in one go.
  const [here] = useState(() => {
    const { conversations, messages } = session.getState().store
    const [view, list] = [conversations[conversationId], messages[conversationId]]
    return view && list
      ? { unread: { seq: view.lastReadSeq, until: list.at(-1)?.seq ?? 0 }, ready: !needsOlder(list, view.lastReadSeq) }
      : null
  })
  const [unread, setUnread] = useState<Unread | null>(here?.unread ?? null)
  const [ready, setReady] = useState(here?.ready ?? false)
  /** The conversation that `unread` and `ready` are about. */
  const visit = useRef(conversationId)
  /** Its first mark is taken, and the pages back to it are here or on their way. */
  const marked = useRef(here?.ready ?? false)
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  /** What only I see here is loaded: the server is told I read this only after that. */
  const privateLoaded = useRef<Promise<unknown>>(Promise.resolve())
  useWaitingThreads(conversationId)
  const visible = useVisible()
  const wasVisible = useRef(true)
  const shouldMark = useRef(makeReadMarker())
  /** The newest message on screen now. */
  const newest = useRef(0)

  // The visit starts over for another conversation.
  useLayoutEffect(() => {
    if (visit.current !== conversationId) {
      visit.current = conversationId
      marked.current = false
      setUnread(null)
      setReady(false)
    }
    setFailed(false)
    shouldMark.current = makeReadMarker()
    newest.current = 0
    const opened = Date.now()
    // A private question belongs to the conversation it was started in.
    session.update((s) => leaveAskBox(s, conversationId))
    let live = true
    privateLoaded.current = loadPrivate(session, conversationId).then((topics) => {
      // Topics just came in under the "N new messages" line and pushed it up: back to the top, unless I went on reading.
      if (live && topics && Date.now() - opened < SETTLING) scrollToUnread()
    })
    return () => {
      live = false
    }
  }, [session, conversationId])

  // Under another pane it isn't the open one: what arrives there counts as unread.
  const onScreen = useContext(OnScreen)
  useEffect(() => {
    if (!onScreen) return
    session.setOpenConversation(conversationId)
    look.current()
    return () => session.setOpenConversation(null)
  }, [session, conversationId, onScreen])

  useEffect(() => {
    let live = true
    setUi((u) => (u.missing === conversationId ? { missing: null } : {}))
    Promise.all([
      session.call("conversations.get", { conversationId: conversationId as never }),
      session.call("messages.list", { conversationId: conversationId as never, beforeSeq: null, limit: PAGE }),
    ]).then(
      ([view, messages]) => {
        if (!live) return
        setFailed(false)
        session.update((s) => withLoaded(s, conversationId, view, messages))
        loadApprovals(session, messages)
        const last = messages.at(-1)?.seq
        if (last !== undefined)
          session
            .call("conversations.markDelivered", { marks: [{ conversationId, seq: last }] as never })
            .catch(() => {})
        const c = view.conversation
        if (route._tag === "Conversation" && c.kind === "room" && c.groupId && c.roomId)
          void replace(sameSide(roomHref(c.groupId, c.roomId)))
        // Messages missed while offline sit past `until`: count them as new.
        if (last !== undefined) setUnread((u) => (u && u.until < last && u.seq < last ? { ...u, until: last } : u))
      },
      (e: { _tag?: string }) => {
        if (!live) return
        if (e._tag === "NotFound" || e._tag === "Forbidden") setUi({ missing: conversationId })
        else setFailed(true)
      },
    )
    return () => {
      live = false
    }
    // Asked again when the connection comes back: it may be gone since. The route only matters for the redirect on the first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, conversationId, tries, online])

  const view = store.conversations[conversationId]
  const list = store.messages[conversationId]
  const last = list?.at(-1)?.seq ?? 0
  const loaded = view !== undefined && list !== undefined

  // The first mark of the visit, and the pages back to the first message after it (at most UNREAD_PAGES more). Before the
  // screen is drawn when they are here already.
  useLayoutEffect(() => {
    if (!view || !list || marked.current) return
    marked.current = true
    setUnread((u) => u ?? { seq: view.lastReadSeq, until: last })
    if (!needsOlder(list, view.lastReadSeq)) return setReady(true)
    let live = true
    const reach = async () => {
      for (let i = 0; live && i < UNREAD_PAGES; i++) {
        const now = session.getState().store.messages[conversationId] ?? []
        if (!needsOlder(now, view.lastReadSeq)) break
        if ((await loadOlder(session, conversationId, now[0]!.seq)) === 0) break
      }
    }
    void reach()
      .catch(() => {})
      .then(() => live && setReady(true))
    return () => {
      live = false
    }
    // Once a visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, conversationId, loaded])

  // What is on screen is read, here and on the server. Asked on every rest of a scroll, so it only writes what is new.
  const look = useRef(() => {})
  look.current = () => {
    const s = session.getState().store
    const known = s.conversations[conversationId]?.lastReadSeq
    const list = s.messages[conversationId]
    if (known === undefined || !list || !ready) return
    const { goneIds } = getUi()
    const last = list.at(-1)?.seq ?? 0
    const at = whole ? last : readTo(list, newest.current, (m) => shownMessages([m], goneIds).length > 0)
    // Further up, what arrives is unread.
    if (onScreen) session.setOpenConversation(conversationId, at >= last)
    if (!visible) {
      wasVisible.current = false
      shouldMark.current({ messages: list, visible, unread: false })
      return
    }
    if (at === 0) return
    const to = Math.max(known, at)
    const row = s.home.find(
      (r) =>
        (r.type === "conversation" && r.conversation.id === conversationId && r.unread) ||
        (r.type === "group" && (r.singleRoomConversationId === conversationId || r.unreadRooms > 0)),
    )
    const fresh = to > known || (to >= last && row !== undefined)
    const send = shouldMark.current({ messages: list.filter((m) => m.seq <= to), visible, unread: fresh })
    const back = !wasVisible.current
    wasVisible.current = true
    // What came while I was away may be enough for Topics, which the server makes from the old mark.
    if (back && to > known) privateLoaded.current = loadPrivate(session, conversationId)
    if (fresh) session.update((x) => markConversationRead(x, conversationId, to))
    if (send)
      void privateLoaded.current.then(() =>
        session.call("conversations.markRead", { conversationId: conversationId as never, seq: to }).catch(() => {}),
      )
  }
  const writing = streamingKey(list ?? [])
  useEffect(() => look.current(), [session, conversationId, loaded, ready, whole, last, writing, visible])

  const onSeen = useCallback((seq: number | null) => {
    newest.current = seq ?? 0
    if (seq !== null) look.current()
  }, [])

  // It was here and isn't any more. Back in my list, it opens again.
  const had = useRef<{ readonly id: string; readonly view: ConversationView } | null>(null)
  if (view) had.current = { id: conversationId, view }
  const gone = !view && had.current?.id === conversationId ? had.current.view : null
  const listed = store.home.some((r) => r.type === "conversation" && r.conversation.id === conversationId)
  useEffect(() => {
    if (gone !== null && listed) setTries((n) => n + 1)
  }, [gone !== null && listed])

  return {
    unread,
    ready: ready && loaded,
    failed: failed && !loaded,
    retry: () => {
      setFailed(false)
      setTries((n) => n + 1)
    },
    gone,
    onSeen,
  }
}
