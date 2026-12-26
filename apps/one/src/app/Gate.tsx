// Signed out, every route shows the auth screen; the address stays, so it opens after sign-in. A server that doesn't
// answer is not a sign-out: the person sees that, and gets in as soon as it does (session/restore.ts).
import { type ReactNode, useState } from "react"
import { AuthView, SignedIn } from "../features/auth/AuthView.tsx"
import { serverLabel, ServerSheet } from "../features/auth/ServerSheet.tsx"
import { t } from "../i18n.ts"
import { useAuth } from "../session/provider.tsx"
import { Button, Empty } from "../ui/index.ts"

/** Outside the shell a screen keeps itself clear of the system bars. */
const Bars = ({ children }: { children: ReactNode }) => (
  <div
    className="flex h-full min-h-0 flex-1 flex-col"
    style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
  >
    {children}
  </div>
)

const Unreachable = () => {
  const { server, pickable, retry } = useAuth()
  const [picking, setPicking] = useState(false)
  return (
    <Bars>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <Empty
          alert
          icon="info"
          title={t("offline.title")}
          text={t("offline.sub", { server: serverLabel(server) })}
          action={
            <div className="flex flex-col gap-2">
              <Button variant="main" onClick={retry}>
                {t("offline.retry")}
              </Button>
              {pickable ? <Button onClick={() => setPicking(true)}>{t("server.change")}</Button> : null}
            </div>
          }
        />
      </div>
      {picking ? <ServerSheet open onClose={() => setPicking(false)} /> : null}
    </Bars>
  )
}

export const Gate = ({ children }: { children: ReactNode }) => {
  const { boot } = useAuth()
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
      return process.env.ONE_PLATFORM === "web" ? (
        <AuthView />
      ) : (
        <Bars>
          <AuthView />
        </Bars>
      )
    case "signed-in":
      return <SignedIn>{children}</SignedIn>
  }
}
