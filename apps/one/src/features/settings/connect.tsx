// Connecting a computer: a one-time command to run there, until it is used or expires. The steps are in ../new/Connect.tsx.
import type { ConnectorLink } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { loadMePage } from "./data.ts"

/** How often a shown command looks for the computer it connects. */
const LOOK = 4000

export const useConnectLink = () => {
  const session = useSession()
  const connectors = useSessionState().store.connectors
  const [link, setLink] = useState<ConnectorLink | null>(null)
  const [expired, setExpired] = useState(false)
  const [known, setKnown] = useState<ReadonlyArray<string>>([])
  useEffect(() => {
    if (!link || expired) return
    const end = setTimeout(() => setExpired(true), Math.max(0, link.expiresAt - Date.now()))
    const tick = setInterval(() => void loadMePage(session).catch(() => {}), LOOK)
    return () => {
      clearTimeout(end)
      clearInterval(tick)
    }
  }, [session, link, expired])
  // The command was used: the new computer is in the list, so the command can go.
  useEffect(() => {
    if (link && connectors.some((c) => !known.includes(c.id))) setLink(null)
  }, [link, connectors, known])
  /** Resolves too when the server doesn't give one: then there is no `link`. */
  const create = () =>
    session.call("connectors.createLink", {}).then(
      (l) => {
        setKnown(connectors.map((c) => c.id))
        setExpired(false)
        setLink(l)
      },
      () => {},
    )
  return { link, expired, create }
}
