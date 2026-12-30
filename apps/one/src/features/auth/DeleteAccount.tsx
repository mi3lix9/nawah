// `/delete-account` for someone who isn't signed in, in any browser: what happens, then the way in. App stores link here.
import type { ServerInfo } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../i18n.ts"
import { useAuth } from "../../session/provider.tsx"
import { Button, Confirm } from "../../ui/index.ts"
import { DeletionFacts } from "../settings/deletionFacts.tsx"
import { Others, PublicPage } from "../policies/PolicyPages.tsx"
import { LanguageButton, StartIcon, StartPage } from "./StartPage.tsx"

export const DeleteAccountStart = ({ info, onSignIn }: { info: ServerInfo; onSignIn: () => void }) => {
  const can = info.accountDeletion
  return (
    <PublicPage title={t("del.title")} end={<LanguageButton />}>
      <p className="m-0 text-body text-pretty wrap-anywhere text-ink-2">{t(can ? "del.startSub" : "del.cantText")}</p>
      {can ? (
        <>
          <Button variant="main" wide onClick={onSignIn}>
            {t("del.signIn")}
          </Button>
          <DeletionFacts goes={null} className="bg-field" />
        </>
      ) : null}
      {info.contact ? (
        <p className="m-0 text-sub wrap-anywhere text-ink-2">
          {t("del.contact")}{" "}
          <a href={`mailto:${info.contact}`} className="font-semibold text-accent-text underline underline-offset-2">
            <bdi>{info.contact}</bdi>
          </a>
        </p>
      ) : null}
      {info.policiesVersion === null ? null : <Others page={null} />}
    </PublicPage>
  )
}

/** It is done: nothing here is theirs any more. */
export const AccountDeleted = ({ info, onLeave }: { info: ServerInfo; onLeave: () => void }) => (
  <StartPage
    info={info}
    words
    language
    art={<StartIcon name="check" />}
    title={t("del.doneTitle")}
    sub={t("del.doneText")}
    acts={
      <Button wide onClick={onLeave}>
        {t("start.toStart")}
      </Button>
    }
  />
)

/** Their password was right, but this server doesn't let them in: the account can still go. */
export const DeleteFromOutside = ({ email, password }: { email: string; password: string }) => {
  const { deleteAccount } = useAuth()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <>
      <Button variant="danger" wide busy={busy} onClick={() => setAsking(true)}>
        {t("del.outside")}
      </Button>
      {failed ? (
        <p role="alert" className="m-0 text-sub wrap-anywhere text-danger">
          {failed}
        </p>
      ) : null}
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("del.sure")}
        text={t("del.lead")}
        action={t("del.do")}
        icon="trash"
        onConfirm={() => {
          setBusy(true)
          setFailed(null)
          deleteAccount({ email: email.trim(), password }).catch((e: Error) => {
            setBusy(false)
            setFailed(e.message)
          })
        }}
      />
    </>
  )
}
