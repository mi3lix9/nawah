// What a Group route needs loaded (web `routeLoads` → OpenGroup / LoadedGroup). Every visit refetches, so a reconnect
// or a stale cache heals itself. Conversations load in their own screen (with the unread divider logic).
import { router } from "one"
import { useEffect } from "react"
import { useSession } from "../session/provider.tsx"
import { groupHref } from "./nav.ts"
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
  return { missing: useUi((u) => u.missing === groupId) }
}
