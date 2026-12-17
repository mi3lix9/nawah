import type { ConnectorLink } from "@nawah/contracts"
import { useFocusEffect } from "expo-router"
import { useCallback, useEffect, useState } from "react"
import { useSession } from "../../bridge/provider.tsx"
import { toastError } from "../../components/toast.tsx"

/** My computers and My Bots, loaded into the store each time the page shows. */
export const useBotsAndComputers = () => {
  const session = useSession()
  const [link, setLink] = useState<ConnectorLink | null>(null)
  const [linkExpired, setLinkExpired] = useState(false)
  const load = useCallback(
    () =>
      Promise.all([session.call("connectors.list", {}), session.call("bots.list", {})]).then(([connectors, bots]) => {
        // The link was used: the new computer is in the list, so the command can go.
        if (connectors.some((k) => !session.getState().store.connectors.some((x) => x.id === k.id))) setLink(null)
        session.update((s) => ({
          ...s,
          connectors,
          bots,
          botStatus: { ...s.botStatus, ...Object.fromEntries(bots.map((b) => [b.bot.id, b.status])) },
        }))
      }, toastError),
    [session],
  )
  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )
  // No live event for a new computer: while a link is on screen, look for it every few seconds.
  useEffect(() => {
    if (!link || linkExpired) return
    const poll = setInterval(load, 4000)
    const expire = setTimeout(() => setLinkExpired(true), Math.max(0, link.expiresAt - Date.now()))
    return () => (clearInterval(poll), clearTimeout(expire))
  }, [link, linkExpired, load])
  const connect = () =>
    session.call("connectors.createLink", {}).then((l) => {
      setLink(l)
      setLinkExpired(false)
    }, toastError)
  return { load, link, linkExpired, connect }
}
