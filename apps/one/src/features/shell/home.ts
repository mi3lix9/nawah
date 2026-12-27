// What a workspace's Home and People load: its Group, and everyone in it.
import { applyGroupGet, type GroupView, homeGroup, homeGroupId } from "@nawah/client"
import type { ConversationMembers } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"

/** The workspace's Group, fetched again on every connect; undefined until loaded. */
export const useHomeGroup = () => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const id = homeGroupId(store)
  useEffect(() => {
    if (id === null || connection !== "online") return
    session
      .call("groups.get", { groupId: id as never })
      .then((view) => session.update((s) => applyGroupGet(s, view)))
      .catch(() => {})
  }, [session, id, connection])
  return homeGroup(store)
}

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
