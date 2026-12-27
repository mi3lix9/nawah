// What one chat has: messages with these words (`messages.search`), or its photos, files or links (`messages.shared`),
// kept to those the words are in.
import type { Message } from "@nawah/contracts"
import { useEffect, useRef, useState } from "react"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { type Inside, insideHas, type InsideKind } from "./find.ts"

const PAGE = 20
/** The server gives as many of a kind at a time; it doesn't look for words in them. */
const SHARED_PAGE = 60
/** Words settle before the server is asked. */
const SETTLE = 200

interface Found {
  readonly list: ReadonlyArray<Message>
  /** Where the next page starts; null: that was all. */
  readonly next: number | null
}

/** Pages of a kind until there is a screen of what the words are in. */
export const sharedWith = async (
  session: Pick<Session, "call">,
  o: { readonly conversationId: string; readonly kind: InsideKind; readonly query: string },
  from: number | null,
): Promise<Found> => {
  const list: Array<Message> = []
  for (let before = from; ;) {
    const page: ReadonlyArray<Message> = await session.call("messages.shared", {
      conversationId: o.conversationId as never,
      kind: o.kind,
      beforeSeq: before,
      limit: SHARED_PAGE,
    })
    list.push(...page.filter((m) => insideHas(m, o.query)))
    before = page.length < SHARED_PAGE ? null : page.at(-1)!.seq
    if (before === null || list.length >= PAGE) return { list, next: before }
  }
}

export interface InsideFound extends Found {
  readonly state: "idle" | "searching" | "done" | "failed" | "offline"
  readonly more: (() => void) | null
  readonly again: () => void
}

export const useInside = ({ conversationId, kind }: Inside, query: string): InsideFound => {
  const session = useSession()
  const q = query.trim().slice(0, 100)
  const [found, setFound] = useState<Found>({ list: [], next: null })
  const [state, setState] = useState<InsideFound["state"]>("idle")
  const [tries, setTries] = useState(0)
  /** The words on screen: an answer to earlier ones is dropped. */
  const turn = useRef(0)
  const idle = kind === null && q.length < 2
  const ask = (had: Found, from: number | null) => {
    const mine = turn.current
    setState("searching")
    const answer: Promise<Found> =
      kind === null
        ? session
            .call("messages.search", { conversationId: conversationId as never, query: q, limit: PAGE })
            .then((list) => ({ list, next: null }))
        : sharedWith(session, { conversationId, kind, query: q }, from)
    answer.then(
      (page) => {
        if (mine !== turn.current) return
        setFound({ list: [...had.list, ...page.list], next: page.next })
        setState("done")
      },
      (e: { _tag?: string }) => mine === turn.current && setState(e._tag === "Offline" ? "offline" : "failed"),
    )
  }
  useEffect(() => {
    turn.current++
    setFound({ list: [], next: null })
    if (idle) return setState("idle")
    setState("searching")
    const timer = setTimeout(() => ask({ list: [], next: null }, null), q === "" ? 0 : SETTLE)
    return () => {
      turn.current++
      clearTimeout(timer)
    }
    // `ask` reads only what is listed.
  }, [session, conversationId, kind, q, idle, tries])
  return {
    ...found,
    state,
    more: found.next !== null && state !== "searching" ? () => ask(found, found.next) : null,
    again: () => setTries((n) => n + 1),
  }
}
