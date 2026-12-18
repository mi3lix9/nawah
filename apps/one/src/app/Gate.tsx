// Signed out, every route shows the auth screen (as the web does); the URL stays, so it opens after sign-in.
import type { ReactNode } from "react"
import { AuthView, SignedIn } from "../features/auth/AuthView.tsx"
import { t } from "../i18n.ts"
import { insets } from "./chrome.ts"
import { useAuth } from "../session/provider.tsx"

export const Gate = ({ children }: { children: ReactNode }) => {
  const { boot } = useAuth()
  if (boot === "checking")
    return (
      <div role="status" className="flex h-full flex-1 items-center justify-center text-sm text-[var(--muted)]">
        {t("starting")}
      </div>
    )
  // Android: no native header out here, so the auth screens pad themselves clear of the system bars (the web needs no wrapper).
  if (boot === "signed-out")
    return insets ? (
      <div className="flex min-h-0 flex-1 flex-col" style={insets}>
        <AuthView />
      </div>
    ) : (
      <AuthView />
    )
  return <SignedIn>{children}</SignedIn>
}
