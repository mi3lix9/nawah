// A large Group's members a page at a time, for one search. Without React, so its rules can be tested.
import type { ConversationMembers, GroupMember, MemberCursor, MemberPage } from "@nawah/contracts"

export type People = Pick<ConversationMembers, "people" | "bots">
export interface Found {
  readonly query: string
  readonly people: People
  /** Their ids, in the order they joined. */
  readonly order: ReadonlyArray<string>
  readonly total: number
  readonly next: MemberCursor | null
}
export interface PagerState {
  /** While another name is looked for, the last answer stays. */
  readonly found: Found | null
  readonly query: string
  readonly failed: boolean
}

export const unite = (a: People | null, b: People): People => {
  if (a === null) return b
  const people = new Set(b.people.map((p) => p.person.id))
  const bots = new Set(b.bots.map((x) => x.bot.id))
  return {
    people: [...a.people.filter((p) => !people.has(p.person.id)), ...b.people],
    bots: [...a.bots.filter((x) => !bots.has(x.bot.id)), ...b.bots],
  }
}

export const memberPager = (o: {
  readonly ask: (query: string, after: MemberCursor | null) => Promise<MemberPage>
  readonly say: (state: PagerState) => void
  /** Every page's members, with their roles. */
  readonly keep: (members: ReadonlyArray<GroupMember>) => void
}) => {
  let state: PagerState = { found: null, query: "", failed: false }
  /** The newest list asked for; an answer for an older one is dropped. */
  let run = 0
  let busy = false
  let wanted = false
  const say = (next: Partial<PagerState>) => {
    state = { ...state, ...next }
    o.say(state)
  }
  const add = (was: Found | null, p: MemberPage): Found => {
    const seen = new Set(was?.order)
    return {
      query: state.query,
      people: unite(was?.people ?? null, p.profiles),
      order: [...(was?.order ?? []), ...p.members.map((m) => m.memberId as string).filter((id) => !seen.has(id))],
      total: p.total,
      next: p.next,
    }
  }
  /** Reads on from `from` until `enough`, and shows it as one. */
  const read = async (from: Found | null, enough: (f: Found) => boolean) => {
    const mine = ++run
    busy = true
    wanted = false
    try {
      let found = from
      do {
        const p = await o.ask(state.query, found?.next ?? null)
        if (mine !== run) return
        o.keep(p.members)
        found = add(found, p)
      } while (found.next !== null && !enough(found))
      busy = false
      say({ found, failed: false })
      if (wanted) more()
    } catch {
      if (mine !== run) return
      busy = false
      // What is on screen stays; only a list with nothing to show says so.
      say({ failed: state.found?.query !== state.query })
    }
  }
  const more = () => {
    const { found, query } = state
    if (busy) wanted = true
    else if (found?.next && found.query === query) void read(found, () => true)
  }
  return {
    search: (query: string) => {
      say({ query, failed: false })
      return read(null, () => true)
    },
    more,
    /** Someone came or went: what was loaded is read again whole, and takes the old list's place at once. */
    refresh: () => {
      const { found, query } = state
      if (found?.query !== query) return read(null, () => true)
      const size = found.next === null ? Infinity : found.order.length
      return read(null, (f) => f.order.length >= size)
    },
    retry: () => {
      say({ failed: false })
      return read(null, () => true)
    },
  }
}
