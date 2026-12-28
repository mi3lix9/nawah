// A long list draws from one store, and every change brings another one: for one reaction all rows on screen were drawn
// again, and so were the chats beside them. A gate stands between the store and what is drawn from it: whatever under it
// asks for the store gets the one it had, until something changes that can be seen there.
import type { Store } from "@nawah/client"
import { createContext, type ReactNode, use, useEffect, useLayoutEffect, useState } from "react"
import { calmState } from "./calm.ts"
import type { Session, SessionState } from "./session.ts"

/** What the session is for the components under a gate. */
export interface Gate {
  readonly read: (session: Session) => SessionState
  readonly subscribe: (session: Session, listener: () => void) => () => void
}
export const OPEN: Gate = { read: calmState, subscribe: (session, listener) => session.subscribe(listener) }
export const GateCtx = createContext(OPEN)

/** Keeps the state it gave for as long as `same` says that nothing `of` shows has changed. */
export const makeGate = <A,>(same: (a: Store, b: Store, of: A) => boolean, outer: Gate = OPEN) => {
  let seen: SessionState | null = null
  let held: SessionState | null = null
  let shown: { readonly of: A } | null = null
  const read: Gate["read"] = (session) => {
    const now = outer.read(session)
    if (now === seen && held) return held
    seen = now
    if (
      held &&
      shown &&
      held.connection === now.connection &&
      held.chats === now.chats &&
      (held.store === now.store || same(held.store, now.store, shown.of))
    )
      return held
    return (held = now)
  }
  const gate: Gate = { read, subscribe: outer.subscribe }
  return {
    gate,
    /** The row is about something else now: it starts from the newest store. */
    about: (of: A) => {
      if (shown && Object.is(shown.of, of)) return
      shown = { of }
      seen = held = null
    },
  }
}

/** Around a row: `same` says whether two stores look the same in it. */
export function StoreGate<A>({
  of,
  same,
  children,
}: {
  of: A
  /** The same function on every draw. */
  same: (a: Store, b: Store, of: A) => boolean
  children: ReactNode
}) {
  const outer = use(GateCtx)
  const [made] = useState(() => makeGate(same, outer))
  made.about(of)
  return <GateCtx value={made.gate}>{children}</GateCtx>
}

/** What nobody sees is drawn once things have been quiet for this long. */
export const QUIET_MS = 600

/** While `closed` it keeps its state until nothing has changed for a moment, or it opens. */
export const makeLatch = (outer: Gate = OPEN, quiet = QUIET_MS) => {
  let closed = false
  let held: SessionState | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()
  const renew = () => {
    clearTimeout(timer)
    timer = undefined
    held = null
    listeners.forEach((l) => l())
  }
  const gate: Gate = {
    read: (session) => (closed ? (held ??= outer.read(session)) : (held = outer.read(session))),
    subscribe: (session, listener) => {
      listeners.add(listener)
      const off = outer.subscribe(session, () => {
        if (!closed) return listener()
        clearTimeout(timer)
        timer = setTimeout(renew, quiet)
      })
      return () => {
        off()
        listeners.delete(listener)
      }
    },
  }
  return {
    gate,
    close: (now: boolean) => {
      if (closed === now) return
      closed = now
      if (!now) renew()
    },
    end: () => clearTimeout(timer),
  }
}

/** Around a pane: under another one it is drawn when there is time for it. */
export function Latch({ closed, children }: { closed: boolean; children: ReactNode }) {
  const outer = use(GateCtx)
  const [made] = useState(() => makeLatch(outer))
  // Before the screen is drawn: what opens is up to date when it is seen.
  useLayoutEffect(() => made.close(closed), [made, closed])
  useEffect(() => () => made.end(), [made])
  return <GateCtx value={made.gate}>{children}</GateCtx>
}
