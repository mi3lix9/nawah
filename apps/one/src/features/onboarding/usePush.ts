// Keeps this device's address with the server, opens the chat of a pressed notification, and takes those away that were read.
import { groupOfConversation, noticeRead, type Store } from "@nawah/client"
import type { PushNotice } from "@nawah/contracts"
import { useEffect } from "react"
import { conversationHref, navigate, roomHref, withSide } from "../../app/nav.ts"
import { clearPush, keepPush, onPushArrived, onPushOpened, type PushRead } from "../../app/push" // no extension: the platform file wins
import { useUi } from "../../app/ui.ts"
import { isVisible, onVisible } from "../../app/visible.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"

/** A Room by its own address when its Group is here: `/c/…` moves to it, and would lose the Thread on the way. */
export const noticeHref = (store: Store, n: Pick<PushNotice, "conversationId" | "threadRootId">): string => {
  if (n.conversationId === null) return "/"
  const room = groupOfConversation(store, n.conversationId)
  return withSide(
    room ? roomHref(room.view.group.id, room.room.room.id) : conversationHref(n.conversationId),
    n.threadRootId === null ? null : { _tag: "thread", rootId: n.threadRootId, pins: false },
  )
}

/** One that came through a relay says nothing of what it is about: with the app in front, it has done its work. */
const readBy =
  (session: Session): PushRead =>
  (n) =>
    n === null ? isVisible() : session.confirmed() && noticeRead(session.getState().store, n)

/** What changes the store changes it often. */
const CLEAR_EVERY_MS = 1000

export const usePush = () => {
  const session = useSession()
  const me: string | undefined = useSessionState().store.me?.person.id
  const mine = useUi((u) => u.pushFor !== null && u.pushFor === me)
  useEffect(() => {
    if (mine) keepPush(session)
  }, [session, mine])
  useEffect(
    () => onPushOpened((to) => void navigate("path" in to ? to.path : noticeHref(session.getState().store, to.notice))),
    [session],
  )
  useEffect(() => {
    if (!mine) return
    const read = readBy(session)
    let timer: ReturnType<typeof setTimeout> | null = null
    const soon = () => {
      timer ??= setTimeout(() => {
        timer = null
        void clearPush(read).catch(() => {})
      }, CLEAR_EVERY_MS)
    }
    soon()
    const stops = [onPushArrived(read), session.subscribe(soon), onVisible(soon)]
    return () => {
      if (timer) clearTimeout(timer)
      for (const stop of stops) stop()
    }
  }, [session, mine])
}
