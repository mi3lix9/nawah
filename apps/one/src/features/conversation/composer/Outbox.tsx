// Sends what waits for a connection, whichever page is open: in the order it was written, one at a time.
import { useEffect, useRef } from "react"
import { getUi, useUi } from "../../../app/ui.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { retrySend } from "./send.ts"
import "./unsent.ts"

/** The connection can look open for a moment after it is gone. */
const AGAIN_MS = 4000

export const Outbox = () => {
  const session = useSession()
  const { connection } = useSessionState()
  const waits = useUi((u) => Object.values(u.pending).some((p) => p.waiting))
  const busy = useRef(false)
  const online = connection === "online"
  useEffect(() => {
    if (!online || !waits) return
    const go = async () => {
      if (busy.current) return
      busy.current = true
      const ids = Object.values(getUi().pending).flatMap((p) => (p.waiting ? [p.clientId] : []))
      for (const id of ids) {
        if (session.getState().connection !== "online") break
        await retrySend(session, id)
      }
      busy.current = false
    }
    void go()
    const timer = setInterval(() => void go(), AGAIN_MS)
    return () => clearInterval(timer)
  }, [session, online, waits])
  return null
}
