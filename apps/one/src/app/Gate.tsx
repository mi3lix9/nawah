// Signed out, every route shows the auth pages; the address stays, so it opens after sign-in. A server that doesn't
// answer is not a sign-out: the person sees that, and gets in as soon as it does (session/restore.ts).
import { type ReactNode, useEffect, useState } from "react"
import { AuthView, ServerDown, SignedIn } from "../features/auth/AuthView.tsx"
import { ServerLine, ServerSheet } from "../features/auth/ServerSheet.tsx"
import { StartIcon, StartPage } from "../features/auth/StartPage.tsx"
import { PublicPolicy } from "../features/policies/PolicyPages.tsx"
import { t } from "../i18n.ts"
import { refreshBlocked, useServerBlocked } from "../session/blockedServers.ts"
import { useAuth } from "../session/provider.tsx"
import { readToken } from "../session/storage.ts"
import { Button } from "../ui/index.ts"
import { useAppRoute } from "./nav.ts"

const Unreachable = () => {
  const { pickable, retry } = useAuth()
  const [picking, setPicking] = useState(false)
  return (
    <>
      <ServerDown
        onRetry={retry}
        invited={false}
        line={pickable ? <ServerLine onChange={() => setPicking(true)} /> : null}
      />
      {picking ? <ServerSheet open onClose={() => setPicking(false)} /> : null}
    </>
  )
}

/** The app's publisher blocked the server this phone is on. */
const Blocked = () => {
  const { info } = useAuth()
  const [picking, setPicking] = useState(false)
  return (
    <>
      <StartPage
        info={info}
        words
        alert
        language
        art={<StartIcon name="ban" warn />}
        title={t("server.blockedTitle")}
        sub={t("server.blockedText")}
        acts={
          <Button variant="main" wide onClick={() => setPicking(true)}>
            {t("server.change")}
          </Button>
        }
      />
      {picking ? <ServerSheet open onClose={() => setPicking(false)} /> : null}
    </>
  )
}

export const Gate = ({ children }: { children: ReactNode }) => {
  const { boot, server } = useAuth()
  const route = useAppRoute()
  const blocked = useServerBlocked(server)
  useEffect(() => void refreshBlocked(), [])
  if (blocked) return <Blocked />
  // Anyone may read them, also while the server is asked whether somebody is signed in here, or when it has said no.
  if (route._tag === "Policy" && boot !== "signed-in" && !(boot === "checking" && readToken() !== null))
    return <PublicPolicy key={route.page} page={route.page} />
  switch (boot) {
    case "checking":
      return (
        <div role="status" className="flex h-full flex-1 items-center justify-center text-sub text-muted">
          {t("starting")}
        </div>
      )
    case "unreachable":
      return <Unreachable />
    case "signed-out":
      return <AuthView />
    case "signed-in":
      return <SignedIn>{children}</SignedIn>
  }
}
