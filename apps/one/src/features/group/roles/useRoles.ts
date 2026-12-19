// The Group's roles in the store: asked once per Group (`roles.list`), then kept current by the session on every
// GroupChanged. Any member may list them; a failure leaves the list empty (chips and pickers just don't show).
import { applyGroupGet, rolesOf, setRoles } from "@nawah/client"
import type { Role } from "@nawah/contracts"
import { useEffect } from "react"
import { useSession, useSessionState } from "../../../session/provider.tsx"

export const useRoles = (groupId: string | null | undefined): ReadonlyArray<Role> => {
  const session = useSession()
  const { store } = useSessionState()
  const loaded = groupId ? store.roles[groupId] !== undefined : true
  useEffect(() => {
    if (!groupId || loaded) return
    session
      .call("roles.list", { groupId: groupId as never })
      .then((roles) => session.update((s) => setRoles(s, groupId, roles)))
      // Members' role ids come with `groups.get`; ask again so chips match the roles just listed.
      .then(() => session.call("groups.get", { groupId: groupId as never }))
      .then((view) => session.update((s) => applyGroupGet(s, view)))
      .catch(() => {})
  }, [session, groupId, loaded])
  return groupId ? rolesOf(store, groupId) : []
}
