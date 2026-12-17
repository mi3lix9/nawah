import { router } from "expo-router"
import { createContext, use, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { layerFor, useAccounts } from "../accounts/provider.tsx"
import { makeSwitcher, type Session, type SessionState } from "./session.ts"

const Ctx = createContext<Session | null>(null)

/** Gives the active account's session to the screens; see `./session.ts` for the API. */
export const SessionProvider = ({ children }: { children: ReactNode }) => {
  const accounts = useAccounts()
  const latest = useRef(accounts)
  latest.current = accounts
  const [switcher] = useState(() =>
    makeSwitcher({
      layerFor: (id) => layerFor(latest.current.state!.accounts.find((a) => a.id === id)!),
      onEnded: (id) => {
        const a = latest.current.state?.accounts.find((x) => x.id === id)
        // The active account ended: close its screens so none of them asks the next account for its ids.
        if (a) void latest.current.end(a).then(() => router.canDismiss() && router.dismissAll())
      },
    }),
  )
  // Idempotent per account, so calling it while rendering is safe. The provider lives as long as the app.
  const session = switcher.use(accounts.active?.id ?? null)
  return <Ctx value={session}>{children}</Ctx>
}

export const useSession = (): Session => {
  const s = use(Ctx)
  if (!s) throw new Error("useSession needs a signed-in account")
  return s
}

/** The active account's store and connection; re-renders when either changes. */
export const useSessionState = (): SessionState => {
  const s = useSession()
  return useSyncExternalStore(s.subscribe, s.getState)
}
