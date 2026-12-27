// Keeps this device's address with the server, and opens the chat of a pressed notification.
import { useEffect } from "react"
import { navigate } from "../../app/nav.ts"
import { keepPush, onPushOpened } from "../../app/push"
import { useUi } from "../../app/ui.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"

export const usePush = () => {
  const session = useSession()
  const me: string | undefined = useSessionState().store.me?.person.id
  const mine = useUi((u) => u.pushFor !== null && u.pushFor === me)
  useEffect(() => {
    if (mine) keepPush(session)
  }, [session, mine])
  useEffect(() => onPushOpened((path) => void navigate(path)), [])
}
