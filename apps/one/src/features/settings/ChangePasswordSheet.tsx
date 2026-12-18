// Port of apps/web/src/features/settings/password.ts: Settings › Security › Change password, a shadcn-style dialog
// (description, three fields, the error, Cancel / Change password). The body only: SheetHost frames it for
// `{ _tag: "ChangePassword" }` (title t("mySettings.changePassword"), close button, `md:max-w-md`), as web's SheetView.
import { useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Button, useToast } from "../../ui/index.ts"
import { reloadSessions } from "./data.ts"

const field =
  "h-9 w-full rounded-md border border-[var(--rule)] bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)]"

type Field = "current" | "next" | "confirm"

export const ChangePasswordSheet = () => {
  const session = useSession()
  const toast = useToast()
  const [pw, setPw] = useState<Record<Field, string>>({ current: "", next: "", confirm: "" })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const close = () => openSheet(null)

  const submit = () => {
    const problem =
      pw.current === ""
        ? t("enterCurrentPassword")
        : pw.next.length < 8
          ? t("mySettings.passwordShort")
          : pw.next !== pw.confirm
            ? t("mySettings.passwordMismatch")
            : null
    if (problem) return setError(problem)
    if (busy) return
    setBusy(true)
    session
      .call("me.changePassword", { current: pw.current as never, next: pw.next as never })
      .then(
        () => {
          close()
          toast(t("mySettings.passwordChanged"))
          reloadSessions()
        },
        (e: Error) => setError(e.message),
      )
      .finally(() => setBusy(false))
  }

  const input = (f: Field, label: string, autoComplete: string) => (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {label}
      <input
        type="password"
        aria-label={label}
        autoComplete={autoComplete}
        {...(f === "current" ? {} : { minLength: 8 })}
        className={field}
        value={pw[f]}
        onChange={(e) => {
          const value = e.currentTarget.value
          setPw((p) => ({ ...p, [f]: value }))
          setError(null)
        }}
      />
    </label>
  )

  return (
    <form
      aria-label={t("mySettings.changePassword")}
      className="flex flex-col gap-4 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <p className="-mt-1 text-sm text-[var(--muted)]">{t("changePasswordAbout")}</p>
      {input("current", t("mySettings.currentPassword"), "current-password")}
      {input("next", t("mySettings.newPassword"), "new-password")}
      {input("confirm", t("mySettings.confirmPassword"), "new-password")}
      <p className="text-xs text-[var(--muted)]">{t("passwordHint")}</p>
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-[color-mix(in_srgb,var(--danger)_30%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]"
        >
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2 pt-1 max-md:flex-col-reverse">
        <Button variant="secondary" onClick={close}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" type="submit" disabled={busy}>
          {t("mySettings.changePassword")}
        </Button>
      </div>
    </form>
  )
}
