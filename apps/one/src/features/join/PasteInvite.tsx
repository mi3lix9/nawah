// "I have an invite link": paste it, and it opens as if it had been pressed.
import { inviteOf, invitePath } from "@nawah/client"
import { useState } from "react"
import { navigate } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { useAuth } from "../../session/provider.tsx"
import { Button, Field, ownErrors, Sheet } from "../../ui/index.ts"
import { elsewhere } from "./links.ts"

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
          placeholder={"\u2066https://…/join/…\u2069"}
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
