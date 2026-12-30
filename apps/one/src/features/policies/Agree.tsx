// Agreeing to the server's policies: the line and the box at sign-up, and the page for people who already have an account
// (specs/policies/SPEC.md §3).
import type { PolicyPage } from "@nawah/contracts"
import { type ReactNode, useState } from "react"
import { deleteAccountHref, navigate, useAppRoute } from "../../app/nav.ts"
import { iso, t } from "../../i18n.ts"
import { useAuth, useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Check } from "../../ui/index.ts"
import { Line, StartIcon, StartPage } from "../auth/StartPage.tsx"
import { Linked } from "./Linked.tsx"
import { PolicySheet, PublicPolicy } from "./PolicyPages.tsx"
import { spansOf } from "./spans.ts"

export const Agree = ({
  ticked,
  onTick,
  missing,
}: {
  ticked: boolean
  onTick: (ticked: boolean) => void
  /** They went on without the box. */
  missing: boolean
}) => {
  const [open, setOpen] = useState<PolicyPage | null>(null)
  return (
    <div className="flex flex-col gap-1">
      <p className="m-0 text-sub wrap-anywhere text-ink-2">
        <Linked line={spansOf(t("pol.agree"))} onPage={setOpen} onPath={(path) => void navigate(path)} />
      </p>
      <Check label={t("pol.age")} checked={ticked} onToggle={onTick} />
      {missing && !ticked ? (
        <p role="alert" className="m-0 text-meta font-medium text-danger">
          {t("pol.ageNeeded")}
        </p>
      ) : null}
      {open ? <PolicySheet page={open} onClose={() => setOpen(null)} /> : null}
    </div>
  )
}

/** Somebody with an account from before these policies: this comes before the app. */
const AgreePage = () => {
  const session = useSession()
  // Not the store's: `learn` brings a newer one here first.
  const { signOut, learn, info: server } = useAuth()
  const [ticked, setTicked] = useState(false)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const agree = () => {
    if (busy) return
    if (!ticked) return setMissing(true)
    setBusy(true)
    setError(null)
    session.call("server.agree", { version: server.policiesVersion ?? "", oldEnough: true }).then(
      (myServer) => session.update((s) => ({ ...s, myServer })),
      (e: Error & { readonly _tag?: string }) => {
        setBusy(false)
        setError(e.message)
        // They changed since this page came: ask for what they are now, and for the box again.
        if (e._tag !== "Invalid") return
        setTicked(false)
        void learn()
      },
    )
  }
  return (
    <StartPage
      info={server}
      art={<StartIcon name="shield" />}
      title={t("pol.stopTitle")}
      sub={t("pol.stopText", { operator: iso(server.operator ?? server.name ?? "Nawah") })}
      form={{ label: t("pol.stopTitle"), onSubmit: agree }}
      acts={
        <>
          <Button variant="main" wide type="submit" busy={busy}>
            {t("pol.stopButton")}
          </Button>
          <Line words={t("pol.dontAgree")} label={t("pol.signOut")} onClick={() => void signOut()} />
          {server.accountDeletion ? (
            <Line words={t("pol.orDelete")} label={t("del.title")} onClick={() => void navigate(deleteAccountHref)} />
          ) : null}
        </>
      }
    >
      {error ? (
        <p role="alert" className="m-0 text-sub wrap-anywhere text-danger">
          {error}
        </p>
      ) : null}
      <Agree ticked={ticked} onTick={setTicked} missing={missing} />
    </StartPage>
  )
}

/** The app, once they agreed. The policies themselves stay open to anyone. */
export const Agreed = ({ children }: { children: ReactNode }) => {
  const { myServer, server } = useSessionState().store
  const route = useAppRoute()
  if (myServer.agreed || server.policiesVersion === null) return children
  // Nobody has to agree to anything to delete their account, or to give what they own to someone first.
  if (route._tag === "SettingsPage" && route.page === "delete-account") return children
  return route._tag === "Policy" ? <PublicPolicy page={route.page} /> : <AgreePage />
}
