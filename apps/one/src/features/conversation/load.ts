// What an open conversation does: load it, keep it read while it's open, and remember where "N new messages" starts.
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
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react"
import { replace, roomHref, sameSide, useAppRoute } from "../../app/nav.ts"
import { setUi } from "../../app/ui.ts"
import { OnScreen, useVisible } from "../../app/visible.ts"
import type { Session } from "../../session/session.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { loadPrivate } from "../summaries/data.ts"
import { scrollToUnread } from "./reveal.ts"

/** Messages a page. */
export const PAGE = 100
/** This long after opening, the list may still go back to the first unread message. */
const SETTLING = 2000

/** The read mark as it was when I opened the conversation, for the "N new messages" divider. */
export interface Unread {
  readonly seq: number
  /** The newest seq loaded when I opened it; later messages don't count as new. */
  readonly until: number
}

/** Merges an older page into the conversation's main flow. */
const mergeOlder = (s: Store, conversationId: string, page: ReadonlyArray<ChatMessage>): Store => {
  const list = s.messages[conversationId] ?? []
  // The page ends where the list starts; a message in both is the list's, which is fresher.
  const first = list[0]?.seq ?? Number.MAX_SAFE_INTEGER
  return { ...s, messages: { ...s.messages, [conversationId]: [...page.filter((m) => m.seq < first), ...list] } }
}

/** An older page before `beforeSeq`; resolves to how many arrived (0: nothing older). */
export const loadOlder = (session: Session, conversationId: string, beforeSeq: number) =>
  session
    .call("messages.list", { conversationId: conversationId as never, beforeSeq, limit: PAGE })
    .then((page) => (session.update((s) => mergeOlder(s, conversationId, page)), page.length))

/** Loads older messages until one of them `is` it (at most 100 pages). They go into the list together: a list of
 *  thousands is drawn once, not once a page. */
export const loadUntil = async (session: Session, conversationId: string, is: (m: ChatMessage) => boolean) => {
  const list = session.getState().store.messages[conversationId] ?? []
  if (list.some(is)) return
  let before = list[0]?.seq ?? Number.MAX_SAFE_INTEGER
  let older: ReadonlyArray<ChatMessage> = []
  for (let i = 0; i < 100; i++) {
    const page = await session.call("messages.list", {
      conversationId: conversationId as never,
      beforeSeq: before,
      limit: PAGE,
    })
    if (page.length === 0) break
    older = [...page, ...older]
    before = page[0]!.seq
    if (page.some(is)) break
  }
  session.update((s) => mergeOlder(s, conversationId, older))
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

export interface OpenConversation {
  readonly unread: Unread | null
  /** The messages are here, back to the first unread one: the list can open where it will stay. */
  readonly ready: boolean
  /** They didn't load. */
  readonly failed: boolean
  readonly retry: () => void
}

/**
 * Opens `conversationId`: loads it (every visit, so a reconnect or a stale cache heals), tells the session it's on
 * screen, marks it read as messages arrive and as Bot replies finish, but only while it can be seen, and remembers the
 * unread mark as it was when opened. A Room opened by its conversation id moves to its Room URL; an id I can't see
 * shows Not found.
 */
export const useOpenConversation = (conversationId: string): OpenConversation => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const online = connection === "online"
  const route = useAppRoute()
  const [unread, setUnread] = useState<Unread | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  /** What only I see here is loaded: the server is told I read this only after that. */
  const privateLoaded = useRef<Promise<unknown>>(Promise.resolve())
  const visible = useVisible()
  const wasVisible = useRef(true)
  const shouldMark = useRef(makeReadMarker())

  // The visit starts over for another conversation.
  useLayoutEffect(() => {
    setUnread(null)
    setReady(false)
    setFailed(false)
    shouldMark.current = makeReadMarker()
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
    if (!view || !list || unread !== null) return
    setUnread({ seq: view.lastReadSeq, until: last })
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
    // Once a visit: `unread` is null only at its start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, conversationId, loaded])

  // While it can be seen, the mark is cleared here and on the server.
  const writing = streamingKey(list ?? [])
  useEffect(() => {
    if (!view || !list || unread === null) return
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
  }, [session, conversationId, loaded, last, unread === null, writing, visible])

  return {
    unread,
    ready: ready && loaded,
    failed: failed && !loaded,
    retry: () => {
      setFailed(false)
      setTries((n) => n + 1)
    },
  }
}
