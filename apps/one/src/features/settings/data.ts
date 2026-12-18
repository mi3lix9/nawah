// Settings data (apps/web commands.ts LoadMePage, LoadSessions): my computers and Bots into the store, my sessions.
import type { SessionInfo } from "@nawah/contracts"
import { useEffect, useState } from "react"
import type { Session } from "../../session/session.ts"
import { useSession } from "../../session/provider.tsx"

/** Loads my computers and Bots (and their status) into the store. Others' sheets call it after a change too. */
export const loadMePage = (session: Session) =>
  Promise.all([session.call("connectors.list", {}), session.call("bots.list", {})]).then(([connectors, bots]) =>
    session.update((s) => ({
      ...s,
      connectors,
      bots,
      botStatus: { ...s.botStatus, ...Object.fromEntries(bots.map((x) => [x.bot.id, x.status])) },
    })),
  )

/** Loads the Settings data once per visit; failures keep what the store has. */
export const useMePageLoad = () => {
  const session = useSession()
  useEffect(() => void loadMePage(session).catch(() => {}), [session])
}

const sessionListeners = new Set<() => void>()
/** Asks an open Security page to load my sessions again (after a password change). */
export const reloadSessions = () => sessionListeners.forEach((l) => l())

/** My sessions (null while loading), and a way to load them again. */
export const useSessions = (): readonly [ReadonlyArray<SessionInfo> | null, () => void] => {
  const session = useSession()
  const [sessions, setSessions] = useState<ReadonlyArray<SessionInfo> | null>(null)
  useEffect(() => {
    let live = true
    const load = () =>
      void session
        .call("me.sessions", {})
        .then((s) => live && setSessions(s))
        .catch(() => {})
    load()
    sessionListeners.add(load)
    return () => {
      live = false
      sessionListeners.delete(load)
    }
  }, [session])
  return [sessions, reloadSessions]
}
