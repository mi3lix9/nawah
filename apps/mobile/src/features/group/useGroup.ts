import type { GroupView } from "@nawah/client"
import { router, useFocusEffect } from "expo-router"
import { useCallback } from "react"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { toast } from "../../components/toast.tsx"

/** Loads a Group into the store (live events keep it current after that). Reloads on focus for fresh unread, and after every reconnect for events missed offline. */
export const loadGroup = (session: ReturnType<typeof useSession>, groupId: string) =>
  session.call("groups.get", { groupId: groupId as never }).then((view: GroupView) => {
    session.update((s) => ({ ...s, groups: { ...s.groups, [view.group.id]: view } }))
    return view
  })

/** The Group on screen; a Group I can't see goes back with the server's words. */
export const useGroup = (groupId: string): GroupView | undefined => {
  const session = useSession()
  const { store, connection } = useSessionState()
  useFocusEffect(
    useCallback(() => {
      if (connection !== "online") return
      loadGroup(session, groupId).catch((e: Error) => {
        toast(e.message)
        if (router.canGoBack()) router.back()
      })
    }, [session, groupId, connection]),
  )
  return store.groups[groupId]
}
