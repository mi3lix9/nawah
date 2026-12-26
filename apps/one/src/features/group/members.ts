// Who is in a Group, for the screens that list them. Up to LARGE everyone comes at once, with who is here now; a larger
// Group comes a part at a time, and the server looks for a name. Shared by the pages beside each other.
import type { GroupView } from "@nawah/client"
import type { ConversationMembers, MemberCursor } from "@nawah/contracts"
import { useEffect, useState, useSyncExternalStore } from "react"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"

export const LARGE = 200
/** The most the server gives at once. */
const PART = 100

export const isLarge = (view: GroupView) => view.members.length > LARGE

type People = Pick<ConversationMembers, "people" | "bots">
interface Loaded {
  /** Everyone, or of a large Group those who came so far. */
  readonly members: People | null
  readonly failed: boolean
  /** The Group's member list it was asked for. */
  readonly of: GroupView["members"] | null
  /** Of a large Group: where the next part starts; null once everyone is here. */
  readonly next: MemberCursor | null
}
const NOTHING: Loaded = { members: null, failed: false, of: null, next: null }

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

const unite = (a: People | null, b: People): People => {
  if (a === null) return b
  const people = new Set(b.people.map((p) => p.person.id))
  const bots = new Set(b.bots.map((x) => x.bot.id))
  return {
    people: [...a.people.filter((p) => !people.has(p.person.id)), ...b.people],
    bots: [...a.bots.filter((x) => !bots.has(x.bot.id)), ...b.bots],
  }
}
const idsOf = (p: People | null) =>
  new Set<string>([...(p?.people ?? []).map((x) => x.person.id), ...(p?.bots ?? []).map((x) => x.bot.id)])

const page = (session: Session, view: GroupView, query: string, after: MemberCursor | null) =>
  session.call("groups.memberPage", { groupId: view.group.id, query, after, limit: PART })

const load = (session: Session, view: GroupView) => {
  const groupId = view.group.id
  const before = read(session, groupId)
  write(session, groupId, { ...before, failed: false, of: view.members })
  const call = isLarge(view)
    ? page(session, view, "", null).then(({ profiles, next }) => ({ members: unite(before.members, profiles), next }))
    : session.call("groups.members", { groupId }).then((members) => ({ members, next: null }))
  call.then(
    (got) => write(session, groupId, { ...got, failed: false, of: view.members }),
    () => write(session, groupId, { ...read(session, groupId), failed: true }),
  )
}

/** Someone came whom the loaded list doesn't have. Who left is left out when it is drawn. */
const outdated = (loaded: Loaded, view: GroupView) => {
  if (loaded.of === view.members) return false
  if (loaded.members === null) return true
  if (isLarge(view)) return false
  const known = idsOf(loaded.members)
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

/** Loads parts of a large Group until these are among them, or everyone is. */
export const useWanted = (view: GroupView, ids: ReadonlyArray<string>) => {
  const session = useSession()
  const loaded = useSyncExternalStore(subscribe, () => read(session, view.group.id))
  const known = idsOf(loaded.members)
  const lacking = isLarge(view) && loaded.next !== null && !loaded.failed && ids.some((id) => !known.has(id))
  const next = loaded.next
  useEffect(() => {
    if (!lacking || next === null) return
    page(session, view, "", next).then(
      (p) => {
        const now = read(session, view.group.id)
        write(session, view.group.id, { ...now, members: unite(now.members, p.profiles), next: p.next })
      },
      () => write(session, view.group.id, { ...read(session, view.group.id), failed: true }),
    )
    // One part at a time: its answer moves `next`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, lacking, next])
  return lacking
}

interface Found {
  readonly key: string
  readonly people: People
  readonly order: ReadonlyArray<string>
  readonly total: number
  readonly next: MemberCursor | null
}

/** A large Group's members whose name or handle has `find`, in the order they joined; more on `loadMore`. */
export const useMemberPages = (view: GroupView, find: string, on: boolean) => {
  const session = useSession()
  const query = find.trim().replace(/^@/, "")
  const key = `${view.group.id} ${query}`
  const [found, setFound] = useState<Found | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (!on) return
    let live = true
    // Typing asks once it pauses.
    const timer = setTimeout(
      () =>
        page(session, view, query, null).then(
          (p) => {
            if (!live) return
            setFailed(null)
            setFound({
              key,
              people: p.profiles,
              order: p.members.map((m) => m.memberId),
              total: p.total,
              next: p.next,
            })
          },
          () => live && setFailed(key),
        ),
      query === "" ? 0 : 200,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
    // Asked again when the Group has another number of members, not at every change of one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, key, on, tries, view.members.length])
  const loadMore = () => {
    if (busy || !found?.next || found.key !== key) return
    setBusy(true)
    page(session, view, query, found.next)
      .then(
        (p) =>
          setFound(
            (f) =>
              f && {
                ...f,
                people: unite(f.people, p.profiles),
                order: [...f.order, ...p.members.map((m) => m.memberId)],
                next: p.next,
              },
          ),
        // It stays where it is; reaching the end again tries again.
        () => {},
      )
      .finally(() => setBusy(false))
  }
  // While another name is looked for, the last answer stays.
  return {
    found,
    waiting: found?.key !== key,
    failed: failed === key,
    retry: () => {
      setFailed(null)
      setTries((n) => n + 1)
    },
    loadMore,
  }
}
