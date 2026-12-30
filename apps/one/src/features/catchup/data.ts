// Catch up: opening it, what there is in it, and what the row needs loaded for that. The calls are in ./load.ts.
import { type CatchUpItem, type CatchUpPage, catchUp, type Store } from "@nawah/client"
import { useEffect, useMemo } from "react"
import { conversationHref, roomHref } from "../../app/nav.ts"
import { setUi } from "../../app/ui.ts"
import type { Session } from "../../session/session.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { useMuteClock } from "../shell/clock.ts"
import { loadGroup, loadPage } from "./load.ts"

let opened = 0
/** Opens it at the circle `from`, or at the first. */
export const openCatchUp = (from: string | null = null) => setUi({ catchUp: { from, n: ++opened } })
export const closeCatchUp = () => setUi({ catchUp: null })

/** What there is to catch up on now. */
export const useCatchUp = (): ReadonlyArray<CatchUpItem> => {
  const { store } = useSessionState()
  const now = useMuteClock(store.home)
  // The clock only matters for who is muted: a new list for each new store is enough.
  return useMemo(() => catchUp(store, now), [store])
}

/** What each session asked for on this connection: the row and the stack ask for the same. */
const askedBy = new WeakMap<Session, Set<string>>()

/**
 * Loads what the circles don't know yet, once a connection: which Rooms of a Group are new (its row only says how many),
 * and the messages of Rooms, for their count and their time. Without an answer a circle stands without them.
 */
export const useCatchUpLoads = (items: ReadonlyArray<CatchUpItem>) => {
  const session = useSession()
  const { connection } = useSessionState()
  useEffect(() => {
    if (connection !== "online") askedBy.delete(session)
  }, [session, connection])
  useEffect(() => {
    if (connection !== "online") return
    const asked = askedBy.get(session) ?? new Set<string>()
    askedBy.set(session, asked)
    const once = (id: string, load: () => Promise<unknown>) => {
      if (asked.has(id)) return
      asked.add(id)
      load().catch(() => {})
    }
    const { messages } = session.getState().store
    for (const item of items) {
      if (item.kind === "group") once(item.row.group.id, () => loadGroup(session, item.row.group.id))
      if (item.kind === "room" && !messages[item.page.conversationId])
        once(item.page.conversationId, () => loadPage(session, item.page.conversationId))
    }
  }, [session, connection, items])
}

export const roomOf = (store: Store, page: CatchUpPage) =>
  page.groupId === null
    ? undefined
    : store.groups[page.groupId]?.rooms.find((r) => r.room.conversationId === page.conversationId)?.room

/** The whole conversation. */
export const hrefOfPage = (store: Store, page: CatchUpPage) => {
  const room = roomOf(store, page)
  return page.groupId !== null && room ? roomHref(page.groupId, room.id) : conversationHref(page.conversationId)
}
