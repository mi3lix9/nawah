// What a Group route needs loaded (web `routeLoads` → OpenGroup / LoadedGroup). Every visit refetches, so a reconnect
// or a stale cache heals itself. Conversations load in their own screen (with the unread divider logic).
import { router } from "one"
import { useEffect, useRef } from "react"
import { t } from "../i18n.ts"
import { useSession, useSessionState } from "../session/provider.tsx"
import { useToast } from "../ui/index.ts"
import { goHome, groupHref } from "./nav.ts"
import { setUi, useUi } from "./ui.ts"

/** Loads a Group into the store; an id I can't see sets `ui.missing`; a room that isn't in it goes to the Group. */
export const useGroupLoad = (groupId: string, roomId?: string): { readonly missing: boolean } => {
  const session = useSession()
  useEffect(() => {
    let live = true
    setUi((u) => (u.missing === groupId ? { missing: null } : {}))
    session
      .call("groups.get", { groupId: groupId as never })
      .then((view) => {
        if (!live) return
        session.update((s) => ({ ...s, groups: { ...s.groups, [view.group.id]: view } }))
        if (roomId !== undefined && !view.rooms.some((r) => r.room.id === roomId))
          void router.replace(groupHref(groupId))
      })
      .catch((e: { _tag?: string }) => {
        // Other failures (offline) keep what the store has; the next visit tries again.
        if (live && (e._tag === "NotFound" || e._tag === "Forbidden")) setUi({ missing: groupId })
      })
    return () => {
      live = false
    }
  }, [session, groupId, roomId])
  // A room lost while open (a role or an overwrite took ViewRoom): leave it gently for its Group.
  const { store } = useSessionState()
  const toast = useToast()
  const lost =
    roomId !== undefined &&
    store.groups[groupId] !== undefined &&
    !store.groups[groupId]!.rooms.some((r) => r.room.id === roomId)
  useEffect(() => {
    if (!lost) return
    toast(t("perm.roomGone"))
    void router.replace(groupHref(groupId))
  }, [lost, groupId])
  useCloseWhenGone(groupId)
  return { missing: useUi((u) => u.missing === groupId) }
}

/** I left or was removed (the store forgot the Group): its screen closes, as Telegram's does. */
const useCloseWhenGone = (groupId: string) => {
  const present = useSessionState().store.groups[groupId] !== undefined
  const seen = useRef<string | null>(null)
  useEffect(() => {
    if (present) seen.current = groupId
    else if (seen.current === groupId) {
      seen.current = null
      // Its sheets and an open thread go too, so nothing of it stays on screen.
      setUi((u) => ({
        sheet: u.sheet && "groupId" in u.sheet && u.sheet.groupId === groupId ? null : u.sheet,
        threadRootId: null,
        threadRename: null,
      }))
      goHome()
    }
  }, [groupId, present])
}
