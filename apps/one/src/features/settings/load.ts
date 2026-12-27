// Loading what a page shows: a skeleton the first time, what it showed before on the next, and again on reconnect.
import { useEffect, useState } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"

export type Loaded = "loading" | "ready" | "failed"

/** What each account has loaded once: opened again it shows at once. */
const known = new WeakMap<Session, Set<string>>()

export const useLoad = (key: string, load: (session: Session) => Promise<unknown>) => {
  const session = useSession()
  const online = useSessionState().connection !== "offline"
  const [state, setState] = useState<Loaded>(() => (known.get(session)?.has(key) ? "ready" : "loading"))
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    let live = true
    load(session).then(
      () => {
        known.set(session, (known.get(session) ?? new Set()).add(key))
        if (live) setState("ready")
      },
      () => live && setState((s) => (s === "ready" ? s : "failed")),
    )
    return () => {
      live = false
    }
    // `load` is a function of the module that asks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, key, turn, online])
  const retry = () => {
    setState("loading")
    setTurn((n) => n + 1)
  }
  return { state, retry }
}
