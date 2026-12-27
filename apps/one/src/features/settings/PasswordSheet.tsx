// Change my password: the one I have, the new one, and a switch to see what I type instead of typing it twice.
import { useState } from "react"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Button, Field, Row, RowGroup, Sheet, useToast } from "../../ui/index.ts"
import { loadSessions } from "./DevicesPage.tsx"
import { Lead, useOffline } from "./pieces.tsx"

const MIN = 8

export const PasswordSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const session = useSession()
  const toast = useToast()
  const offline = useOffline()
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [show, setShow] = useState(false)
  const [wrong, setWrong] = useState<{ readonly field: "current" | "next"; readonly text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const save = () => {
    if (busy || offline) return
    if (current === "") return setWrong({ field: "current", text: t("enterCurrentPassword") })
    // No password is shorter, so this one can't be right.
    if (current.length < MIN) return setWrong({ field: "current", text: t("password.wrong") })
    if (next.length < MIN) return setWrong({ field: "next", text: t("mySettings.passwordShort") })
    setBusy(true)
    session
      .call("me.changePassword", { current: current as never, next: next as never })
      .then(
        () => {
          onClose()
          toast(t("mySettings.passwordChanged"))
          void loadSessions(session).catch(() => {})
        },
        (e: Error & { _tag?: string }) =>
          setWrong({ field: "current", text: e._tag === "Invalid" ? t("password.wrong") : e.message }),
      )
      .finally(() => setBusy(false))
  }
  const type = show ? "text" : "password"
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("password.change")}
      title={t("password.change")}
      className="md:max-w-110"
      foot={
        <Button variant="main" wide busy={busy} disabled={offline} onClick={save}>
          {t("mySettings.changePassword")}
        </Button>
      }
    >
      <form
        aria-label={t("password.change")}
        className="flex flex-col gap-3 px-3 pb-2"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <Field
          label={t("password.now")}
          type={type}
          autoComplete="current-password"
          data-autofocus=""
          value={current}
          onChange={(v) => {
            setCurrent(v)
            setWrong(null)
          }}
          error={wrong?.field === "current" ? wrong.text : null}
        />
        <Field
          label={t("mySettings.newPassword")}
          type={type}
          autoComplete="new-password"
          value={next}
          onChange={(v) => {
            setNext(v)
            setWrong(null)
          }}
          hint={t("password.rule")}
          error={wrong?.field === "next" ? wrong.text : null}
        />
        <RowGroup className="bg-field">
          <Row icon="eye" label={t("password.show")} on={show} onToggle={setShow} />
        </RowGroup>
        <Lead className="px-1">{t("password.others")}</Lead>
        {/* Enter in either field saves. */}
        <button type="submit" tabIndex={-1} aria-hidden="true" className="hidden" />
      </form>
    </Sheet>
  )
}
