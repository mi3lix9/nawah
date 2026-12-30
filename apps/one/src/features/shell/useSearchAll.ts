// The messages of every chat of mine that have these words (`messages.searchAll`), a page at a time. Until the server
// answers, and where it can't, the messages of this device stand in.
import { isFromBlocked } from "@nawah/client"
import type { SearchHit, SearchPage } from "@nawah/contracts"
import { useEffect, useMemo, useRef, useState } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"

const PAGE = 20
/** Words settle before the server is asked. */
const SETTLE = 200

export interface Everywhere {
  /** null: nothing from the server for these words. */
  readonly hits: ReadonlyArray<SearchHit> | null
  readonly members: SearchPage["members"] | null
  readonly state: "idle" | "searching" | "done" | "failed" | "offline"
  /** Asks for the next page; null when there is none. */
  readonly more: (() => void) | null
}

const NONE = { hits: null, members: null, next: null } as const
type Held = {
  readonly hits: ReadonlyArray<SearchHit> | null
  readonly members: SearchPage["members"] | null
  readonly next: SearchPage["next"]
}

const joined = (a: SearchPage["members"] | null, b: SearchPage["members"]): SearchPage["members"] =>
  a === null
    ? b
    : {
        people: [...a.people, ...b.people],
        bots: [...a.bots, ...b.bots],
        guests: [...a.guests, ...b.guests],
        former: [...a.former, ...b.former],
      }

export const useSearchAll = (query: string, wanted: boolean): Everywhere => {
  const session = useSession()
  const { connection, store } = useSessionState()
  const q = query.trim().slice(0, 100)
  const [held, setHeld] = useState<Held>(NONE)
  const [state, setState] = useState<Everywhere["state"]>("idle")
  /** The words on screen: an answer to earlier ones is dropped. */
  const turn = useRef(0)
  const online = connection === "online"
  const ask = (before: SearchPage["next"], had: Held) => {
    const mine = turn.current
    setState("searching")
    session.call("messages.searchAll", { query: q, before, limit: PAGE }).then(
      (page) => {
        if (mine !== turn.current) return
        setHeld({
          hits: [...(had.hits ?? []), ...page.hits],
          members: joined(had.members, page.members),
          next: page.next,
        })
        setState("done")
      },
      (e: { _tag?: string }) => mine === turn.current && setState(e._tag === "Offline" ? "offline" : "failed"),
    )
  }
  useEffect(() => {
    turn.current++
    setHeld(NONE)
    if (!wanted || q.length < 2) return setState("idle")
    if (!online) return setState("offline")
    setState("searching")
    const timer = setTimeout(() => ask(null, NONE), SETTLE)
    return () => clearTimeout(timer)
    // `ask` reads only what is listed.
  }, [session, q, wanted, online])
  // The messages of this device leave them out too (./find.ts).
  const hits = useMemo(
    () => held.hits?.filter((h) => !isFromBlocked(store, h.message)) ?? null,
    [held.hits, store.blocked],
  )
  return {
    hits,
    members: held.members,
    state,
    more: held.next !== null && state !== "searching" ? () => ask(held.next, held) : null,
  }
}
