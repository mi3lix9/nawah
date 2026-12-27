// Signed out, every route shows the auth pages; the address stays, so it opens after sign-in. A server that doesn't
// answer is not a sign-out: the person sees that, and gets in as soon as it does (session/restore.ts).
import { type ReactNode, useState } from "react"
import { AuthView, ServerDown, SignedIn } from "../features/auth/AuthView.tsx"
import { ServerLine, ServerSheet } from "../features/auth/ServerSheet.tsx"
import { t } from "../i18n.ts"
import { useAuth } from "../session/provider.tsx"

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
      return <AuthView />
    case "signed-in":
      return <SignedIn>{children}</SignedIn>
  }
}
