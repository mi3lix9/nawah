// Keeps this device's address with the server, and opens the chat of a pressed notification.
import { useEffect } from "react"
import { navigate } from "../../app/nav.ts"
import { keepPush, onPushOpened } from "../../app/push"
import { useSession } from "../../session/provider.tsx"

export const usePush = () => {
  const session = useSession()
  useEffect(() => {
    keepPush(session)
    return onPushOpened((path) => void navigate(path))
  }, [session])
}
