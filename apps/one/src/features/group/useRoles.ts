// The Group's roles in the store: asked once per Group (`roles.list`), then kept current by the session on every
// GroupChanged. Any member may list them; a failure leaves the list empty (chips and pickers just don't show).
import { rolesOf, setRoles } from "@nawah/client"
import type { Role } from "@nawah/contracts"
import { useEffect } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { useLoad } from "../agents/data.ts"

const load = (session: Session, groupId: string) =>
  session
    .call("roles.list", { groupId: groupId as never })
    .then((roles) => session.update((s) => setRoles(s, groupId, roles)))

export const useRoles = (groupId: string | null | undefined): ReadonlyArray<Role> => {
  const session = useSession()
  const { store } = useSessionState()
  const loaded = groupId ? store.roles[groupId] !== undefined : true
  useEffect(() => {
    if (!groupId || loaded) return
    load(session, groupId).catch(() => {})
  }, [session, groupId, loaded])
  return groupId ? rolesOf(store, groupId) : []
}

/** The same for the pages about roles, which say when the list didn't come. */
export const useRoleList = (groupId: string) => {
  const { error, retry } = useLoad(groupId, load)
  return { roles: rolesOf(useSessionState().store, groupId), failed: error !== null, retry }
}
