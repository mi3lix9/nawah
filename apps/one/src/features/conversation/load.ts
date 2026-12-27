// What an open conversation does, from apps/web/src/app/App.ts (OpenConversation, LoadedConversation, readOpen,
// settleUnread, LoadedOlder): load it, keep it read while it's open, and remember where "N new messages" starts.
import {
  leaveAskBox,
  makeReadMarker,
  markConversationRead,
  needsOlder,
  type Store,
  streamingKey,
  UNREAD_PAGES,
  unknownApprovals,
  withLoaded,
} from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import { useContext, useEffect, useRef, useState } from "react"
import { replace, roomHref, sameSide, useAppRoute } from "../../app/nav.ts"
import { setUi } from "../../app/ui.ts"
import { OnScreen, useVisible } from "../../app/visible.ts"
import type { Session } from "../../session/session.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { loadPrivate } from "../summaries/data.ts"
import { scrollToUnread } from "./reveal.ts"

/** Messages a page (the web's). */
export const PAGE = 100

/** The read mark as it was when I opened the conversation, for the "N new messages" divider. */
export interface Unread {
  readonly seq: number
  /** The newest seq loaded when I opened it; later messages don't count as new. */
  readonly until: number
}

/** Merges an older page into the conversation's main flow. */
const mergeOlder = (s: Store, conversationId: string, page: ReadonlyArray<ChatMessage>): Store => {
  const list = s.messages[conversationId] ?? []
  const merged = [...page.filter((m) => !list.some((x) => x.id === m.id)), ...list].sort((a, b) => a.seq - b.seq)
  return { ...s, messages: { ...s.messages, [conversationId]: merged } }
}

/** An older page before `beforeSeq`; resolves to how many arrived (0: nothing older). */
export const loadOlder = (session: Session, conversationId: string, beforeSeq: number) =>
  session
    .call("messages.list", { conversationId: conversationId as never, beforeSeq, limit: PAGE })
    .then((page) => (session.update((s) => mergeOlder(s, conversationId, page)), page.length))

/** Older pages until `seq` is loaded (at most 10 pages, 1,000 messages). */
export const loadUntil = async (session: Session, conversationId: string, seq: number) => {
  for (let i = 0; i < 10; i++) {
    const before = session.getState().store.messages[conversationId]?.[0]?.seq ?? Number.MAX_SAFE_INTEGER
    if (before <= seq) return
    if ((await loadOlder(session, conversationId, before)) === 0) return
  }
}

/** Approval cards of my Bots the store doesn't have: only the owner can read one. */
export const loadApprovals = (session: Session, messages: ReadonlyArray<ChatMessage>) => {
  const ids = unknownApprovals(session.getState().store, messages)
  if (ids.length === 0) return
  void Promise.all(ids.map((id) => session.call("approvals.get", { approvalId: id as never }).catch(() => null))).then(
    (found) =>
      session.update((s) => ({
        ...s,
        approvals: { ...Object.fromEntries(found.flatMap((a) => (a ? [[a.id, a]] : []))), ...s.approvals },
      })),
  )
}

/**
 * Opens `conversationId`: loads it (every visit, so a reconnect or a stale cache heals), tells the session it's on
 * screen, marks it read as messages arrive and as Bot replies finish, but only while it can be seen, and returns
 * the unread mark as it was when opened. A Room opened by its conversation id moves to its Room URL; an id I can't see
 * shows Not found.
 */
export const useOpenConversation = (conversationId: string): Unread | null => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const online = connection === "online"
  const route = useAppRoute()
  const [unread, setUnread] = useState<Unread | null>(null)
  const settle = useRef({ pages: 0, loading: false, scrolled: false })
  /** What only I see here is loaded: the server is told I read this only after that. */
  const privateLoaded = useRef<Promise<unknown>>(Promise.resolve())
  const visible = useVisible()
  const wasVisible = useRef(true)
  const shouldMark = useRef(makeReadMarker())

  // The visit starts over for another conversation.
  useEffect(() => {
    setUnread(null)
    settle.current = { pages: 0, loading: false, scrolled: false }
    shouldMark.current = makeReadMarker()
    // A private question belongs to the conversation it was started in.
    session.update((s) => leaveAskBox(s, conversationId))
    let live = true
    privateLoaded.current = loadPrivate(session, conversationId).then((topics) => {
      // Topics just came in under the divider and pushed it up: bring it back to the top.
      if (live && topics && settle.current.scrolled) scrollToUnread()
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
        if (live && (e._tag === "NotFound" || e._tag === "Forbidden")) setUi({ missing: conversationId })
      },
    )
    return () => {
      live = false
    }
    // Asked again when the connection comes back: it may be gone since. The route only matters for the redirect on the first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, conversationId, online])

  // readOpen: keep the first mark of the visit, then clear the mark here and on the server.
  const view = store.conversations[conversationId]
  const list = store.messages[conversationId]
  const last = list?.at(-1)?.seq ?? 0
  const writing = streamingKey(list ?? [])
  useEffect(() => {
    if (!view || !list) return
    if (unread === null) {
      setUnread({ seq: view.lastReadSeq, until: last })
      return
    }
    const s = session.getState().store
    const row = s.home.find(
      (r) =>
        (r.type === "conversation" && r.conversation.id === conversationId && r.unread) ||
        (r.type === "group" && (r.singleRoomConversationId === conversationId || r.unreadRooms > 0)),
    )
    const known = s.conversations[conversationId]?.lastReadSeq ?? 0
    const fresh = last > known || row !== undefined
    const send = shouldMark.current({ messages: list, visible, unread: fresh })
    const back = visible && !wasVisible.current
    wasVisible.current = visible
    if (!visible) return
    // What came while I was away may be enough for Topics, which the server makes from the old mark.
    if (back && last > known) privateLoaded.current = loadPrivate(session, conversationId)
    session.update((x) => markConversationRead(x, conversationId, last))
    if (send && last > 0)
      void privateLoaded.current.then(() =>
        session.call("conversations.markRead", { conversationId: conversationId as never, seq: last }).catch(() => {}),
      )
  }, [session, conversationId, view !== undefined, list !== undefined, last, unread === null, writing, visible])

  // settleUnread: load older pages to reach the first unread (at most UNREAD_PAGES), then scroll to it once.
  useEffect(() => {
    const st = settle.current
    if (!unread || !list || st.scrolled || st.loading) return
    if (needsOlder(list, unread.seq) && st.pages < UNREAD_PAGES) {
      st.loading = true
      st.pages++
      loadOlder(session, conversationId, list[0]!.seq).then(
        (n) => {
          st.loading = false
          // An empty page means there's nothing older: stop looking.
          if (n === 0) st.pages = UNREAD_PAGES
          setUnread((u) => (u ? { ...u } : u))
        },
        () => {
          st.loading = false
          st.pages = UNREAD_PAGES
        },
      )
      return
    }
    st.scrolled = true
    scrollToUnread()
  }, [session, conversationId, unread, list])

  return unread
}
