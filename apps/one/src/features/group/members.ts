// Who is in a Group, for the screens that list them. Up to LARGE everyone comes at once, with who is here now; a larger
// Group comes a part at a time, and the server looks for a name. Shared by the pages beside each other.
import { type GroupView, isCapped, keepMembers } from "@nawah/client"
import type { MemberCursor } from "@nawah/contracts"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { memberPager, type PagerState, type People, unite } from "./memberPager.ts"

const LARGE = 200
/** The most the server gives at once. */
const PART = 100
/** Changes this close together are read as one. */
const SETTLE = 300

export const isLarge = (view: GroupView) => isCapped(view) || view.members.length > LARGE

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

const idsOf = (p: People | null) =>
  new Set<string>([...(p?.people ?? []).map((x) => x.person.id), ...(p?.bots ?? []).map((x) => x.bot.id)])

/** Its members go to the store too, with their roles: a large Group's own list leaves people out. */
const page = (session: Session, view: GroupView, query: string, after: MemberCursor | null) =>
  session.call("groups.memberPage", { groupId: view.group.id, query, after, limit: PART }).then((p) => {
    session.update((s) => keepMembers(s, view.group.id, p.members))
    return p
  })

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

const onward = (session: Session, view: GroupView, next: MemberCursor) =>
  page(session, view, "", next).then(
    (p) => {
      const now = read(session, view.group.id)
      write(session, view.group.id, { ...now, members: unite(now.members, p.profiles), next: p.next })
    },
    () => write(session, view.group.id, { ...read(session, view.group.id), failed: true }),
  )

/** Loads parts of a large Group until these are among them, or everyone is. */
export const useWanted = (view: GroupView, ids: ReadonlyArray<string>) => {
  const session = useSession()
  const loaded = useSyncExternalStore(subscribe, () => read(session, view.group.id))
  const known = idsOf(loaded.members)
  const unknown = isLarge(view) && loaded.members !== null && !loaded.failed && ids.some((id) => !known.has(id))
  const lacking = unknown && loaded.next !== null
  // Everyone was read, and then the Group changed: someone new is among them.
  const late = unknown && loaded.next === null && loaded.of !== view.members
  useEffect(() => {
    if (late) load(session, view)
  }, [session, late, view])
  const next = loaded.next
  useEffect(() => {
    if (!lacking || next === null) return
    void onward(session, view, next)
    // One part at a time: its answer moves `next`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, lacking, next])
  return lacking
}

/** For a capped Group: reading the members it leaves out, as far as I want to look. null: everyone is known. */
export const useReadOn = (view: GroupView) => {
  const session = useSession()
  const loaded = useSyncExternalStore(subscribe, () => read(session, view.group.id))
  const [busy, setBusy] = useState(false)
  if (!isCapped(view) || loaded.members === null || loaded.next === null) return null
  const next = loaded.next
  return {
    busy,
    read: loaded.members.people.length + loaded.members.bots.length,
    more: () => {
      setBusy(true)
      void onward(session, view, next).finally(() => setBusy(false))
    },
  }
}

/** How many are in the Group, Bots too; null until a capped one was asked. */
export const useMemberTotal = (view: GroupView | undefined): number | null => {
  const session = useSession()
  const [total, setTotal] = useState<{ readonly id: string; readonly n: number } | null>(null)
  const capped = view !== undefined && isCapped(view)
  useEffect(() => {
    if (!view || !capped) return
    let live = true
    const timer = setTimeout(
      () =>
        session.call("groups.memberPage", { groupId: view.group.id, query: "", after: null, limit: 1 }).then(
          (p) => live && setTotal({ id: view.group.id, n: p.total }),
          () => {},
        ),
      SETTLE,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, capped, view?.members])
  if (!view) return null
  return capped ? (total?.id === view.group.id ? total.n : null) : view.members.length
}

const NONE: PagerState = { found: null, query: "", failed: false }

/** A large Group's members whose name or handle has `find`, in the order they joined; more on `loadMore`. */
export const useMemberPages = (view: GroupView, find: string, on: boolean) => {
  const session = useSession()
  const groupId = view.group.id
  const query = find.trim().replace(/^@/, "")
  const [state, setState] = useState(NONE)
  const pager = useMemo(
    () =>
      memberPager({
        ask: (q, after) => session.call("groups.memberPage", { groupId, query: q, after, limit: PART }),
        say: setState,
        keep: (members) => session.update((s) => keepMembers(s, groupId, members)),
      }),
    [session, groupId],
  )
  useEffect(() => {
    if (!on) return
    // Typing asks once it pauses.
    const timer = setTimeout(() => void pager.search(query), query === "" ? 0 : 200)
    return () => clearTimeout(timer)
  }, [pager, query, on])
  // Someone joined, left or got a role: what is loaded is read again, once for changes close together.
  const seen = useRef(view.members)
  useEffect(() => {
    if (!on || seen.current === view.members) return
    const timer = setTimeout(() => {
      seen.current = view.members
      void pager.refresh()
    }, SETTLE)
    return () => clearTimeout(timer)
  }, [pager, on, view.members])
  return {
    found: state.found,
    waiting: state.found?.query !== query,
    failed: state.failed,
    retry: () => void pager.retry(),
    loadMore: pager.more,
  }
}
