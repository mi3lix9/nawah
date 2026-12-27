// What a Group route needs loaded (web `routeLoads` → OpenGroup / LoadedGroup). Every visit refetches, so a reconnect
// or a stale cache heals itself. Conversations load in their own screen (with the unread divider logic).
import { useEffect, useRef } from "react"
import { useSession, useSessionState } from "../session/provider.tsx"
import { deletedByMe } from "../features/group/deleted.ts"
import { t } from "../i18n.ts"
import { toasts } from "../ui/toasts.ts"
import { goHome } from "./nav.ts"
import { setUi, useUi } from "./ui.ts"

/** Loads a Group into the store; an id I can't see sets `ui.missing`. A Room that isn't in it says so (./pages.tsx). */
export const useGroupLoad = (groupId: string, roomId?: string): { readonly missing: boolean } => {
  const session = useSession()
  // Asked again when the connection comes back: it may be gone since.
  const online = useSessionState().connection === "online"
  useEffect(() => {
    session.setOpenGroup(groupId)
    return () => session.setOpenGroup(null)
  }, [session, groupId])
  useEffect(() => {
    let live = true
    setUi((u) => (u.missing === groupId ? { missing: null } : {}))
    session
      .call("groups.get", { groupId: groupId as never })
      .then((view) => {
        if (!live) return
        session.update((s) => ({ ...s, groups: { ...s.groups, [view.group.id]: view } }))
      })
      .catch((e: { _tag?: string }) => {
        // Other failures (offline) keep what the store has; the next visit tries again.
        if (live && (e._tag === "NotFound" || e._tag === "Forbidden")) setUi({ missing: groupId })
      })
    return () => {
      live = false
    }
  }, [session, groupId, roomId, online])
  useCloseWhenGone(groupId)
  return { missing: useUi((u) => u.missing === groupId) }
}

/** I left or was removed (the store forgot the Group): its screen closes, as Telegram's does, and a note says why. */
const useCloseWhenGone = (groupId: string) => {
  const name = useSessionState().store.groups[groupId]?.group.name
  const seen = useRef<{ readonly id: string; readonly name: string } | null>(null)
  useEffect(() => {
    if (name !== undefined) seen.current = { id: groupId, name }
    else if (seen.current?.id === groupId) {
      if (!deletedByMe(groupId)) toasts.show(t("talk.noLongerIn", { name: seen.current.name }))
      seen.current = null
      // Its sheets and an open thread go too, so nothing of it stays on screen.
      setUi((u) => ({
        sheet: u.sheet && "groupId" in u.sheet && u.sheet.groupId === groupId ? null : u.sheet,
        threadRootId: null,
        threadRename: null,
      }))
      goHome()
    }
  }, [groupId, name])
}
