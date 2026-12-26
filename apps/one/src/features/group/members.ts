// Everyone in a Group with their presence, for the screens that list them: asked once, kept while the Group's own
// member list says the same, and shared by the pages beside each other.
import type { GroupView } from "@nawah/client"
import type { ConversationMembers } from "@nawah/contracts"
import { useEffect, useSyncExternalStore } from "react"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"

interface Loaded {
  readonly members: ConversationMembers | null
  readonly failed: boolean
  /** The Group's member list it was asked for. */
  readonly of: GroupView["members"] | null
}
const NOTHING: Loaded = { members: null, failed: false, of: null }

/** By session: another account starts with nothing. */
const kept = new WeakMap<Session, Map<string, Loaded>>()
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
const read = (session: Session, groupId: string) => kept.get(session)?.get(groupId) ?? NOTHING
const write = (session: Session, groupId: string, next: Loaded) => {
  if (!kept.has(session)) kept.set(session, new Map())
  kept.get(session)!.set(groupId, next)
  for (const f of listeners) f()
}

const load = (session: Session, view: GroupView) => {
  const groupId = view.group.id
  const before = read(session, groupId)
  write(session, groupId, { members: before.members, failed: false, of: view.members })
  session.call("groups.members", { groupId }).then(
    (members) => write(session, groupId, { members, failed: false, of: view.members }),
    () => write(session, groupId, { ...read(session, groupId), failed: true }),
  )
}

/** Someone came whom the loaded list doesn't have. Who left is left out when it is drawn. */
const outdated = (loaded: Loaded, view: GroupView) => {
  if (loaded.of === view.members) return false
  if (loaded.members === null) return true
  const known = new Set<string>([
    ...loaded.members.people.map((p) => p.person.id),
    ...loaded.members.bots.map((b) => b.bot.id),
  ])
  return view.members.some((m) => !known.has(m.memberId))
}

export const useMembers = (view: GroupView) => {
  const session = useSession()
  const loaded = useSyncExternalStore(subscribe, () => read(session, view.group.id))
  useEffect(() => {
    if (outdated(read(session, view.group.id), view)) load(session, view)
  }, [session, view])
  return {
    members: loaded.members,
    failed: loaded.failed && loaded.members === null,
    retry: () => load(session, view),
  }
}
