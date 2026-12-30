// What a workspace's company tab and People load: its main Group, and everyone in it.
import { applyGroupGet, type GroupView, homeGroup, homeGroupId } from "@nawah/client"
import type { ConversationMembers } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"

/** The workspace's main Group, fetched again on every connect; undefined until loaded. */
export const useHomeGroup = () => useCompany().view

/** The same, and whether it didn't load. */
export const useCompany = () => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const id = homeGroupId(store)
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (id === null || connection !== "online") return
    setFailed(false)
    session
      .call("groups.get", { groupId: id as never })
      .then((view) => session.update((s) => applyGroupGet(s, view)))
      .catch(() => setFailed(true))
  }, [session, id, connection, tries])
  const view = homeGroup(store)
  // Without a connection it isn't asked for.
  return {
    view,
    failed: view === undefined && (failed || connection === "offline"),
    retry: () => setTries((n) => n + 1),
  }
}

/** The company's people, to pick from before anything is typed; none on an open server. */
export const useColleagues = () => useGroupMembers(useHomeGroup()).members?.people.slice(0, 50) ?? []

/** Everyone in the Group, again whenever someone joins or leaves; null until loaded. */
export const useGroupMembers = (
  view: GroupView | undefined,
): { readonly members: ConversationMembers | null; readonly failed: boolean; readonly retry: () => void } => {
  const session = useSession()
  const [members, setMembers] = useState<ConversationMembers | null>(null)
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const groupId = view?.group.id
  const ids = view?.members.map((m) => m.memberId).join(",")
  useEffect(() => {
    if (groupId === undefined) return
    let live = true
    setFailed(false)
    session.call("groups.members", { groupId }).then(
      (m) => live && setMembers(m),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [session, groupId, ids, tries])
  return { members, failed: failed && members === null, retry: () => setTries((n) => n + 1) }
}
