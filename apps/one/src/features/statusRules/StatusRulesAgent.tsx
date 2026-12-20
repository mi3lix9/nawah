// Runs while I'm signed in: keeps my rules' time zone in step with this device, and watches my places on a phone.
import { useEffect } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { PlaceWatcher } from "./PlaceWatcher"

const deviceZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

export const StatusRulesAgent = () => {
  const session = useSession()
  const { store } = useSessionState()
  const zone = store.statusRules.timeZone
  // Once the rules have loaded (a server without them answers nothing and stays quiet).
  const loaded = store.me !== null
  useEffect(() => {
    const mine = deviceZone()
    if (!loaded || !mine || mine === zone) return
    void session.call("statusRules.setTimeZone", { timeZone: mine }).then(
      () => session.update((s) => ({ ...s, statusRules: { ...s.statusRules, timeZone: mine } })),
      () => undefined,
    )
  }, [loaded, zone, session])
  return <PlaceWatcher />
}
