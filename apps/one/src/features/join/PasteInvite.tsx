// "I have an invite link": paste it, and it opens as if it had been pressed.
import { type Invite, inviteOf, invitePath } from "@nawah/client"
import { useState } from "react"
import { homeHref, navigate } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { useAuth } from "../../session/provider.tsx"
import type { Server } from "../../session/server.ts"
import { Button, Field, ownErrors, Sheet } from "../../ui/index.ts"
import { absoluteHref } from "../shell/platform.ts"

/** The other server's address when a link isn't for this one; null when it is, or can't be told. */
export const elsewhere = (invite: Invite, server: Server | null): string | null => {
  if (invite.origin === null || server?.kind !== "real") return null
  const host = (url: string) => new URL(url).host
  // In the browser the app may stand at another address than its server; links name the app's.
  const page = absoluteHref(homeHref)
  const here = [server.url, ...(page === homeHref ? [] : [page])].map(host)
  return here.includes(host(invite.origin)) ? null : host(invite.origin)
}

export const PasteInvite = ({ onClose }: { onClose: () => void }) => {
  const { server } = useAuth()
  const [link, setLink] = useState("")
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    const invite = inviteOf(link)
    if (invite === null) return setError(t(link.trim() === "" ? "auth.err.inviteEmpty" : "auth.err.invite"))
    const other = elsewhere(invite, server)
    if (other !== null) return setError(t("invite.otherServer", { host: `\u2066${other}\u2069` }))
    onClose()
    void navigate(invitePath(invite))
  }
  return (
    <Sheet label={t("invite.pasteTitle")} title={t("invite.pasteTitle")} open onCancel={onClose}>
      <form
        {...ownErrors}
        aria-label={t("invite.pasteTitle")}
        className="flex flex-col gap-4 px-4 pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <p className="m-0 text-body text-ink-2">{t("invite.pasteSub")}</p>
        <Field
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          label={t("start.inviteLink")}
          inputMode="url"
          enterKeyHint="go"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="https://…/join/…"
          value={link}
          onChange={(v) => {
            setLink(v)
            setError(null)
          }}
          error={error}
        />
        <Button variant="main" wide type="submit">
          {t("start.continue")}
        </Button>
      </form>
    </Sheet>
  )
}
