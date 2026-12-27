// Small sheets' bodies that others use too: a line to copy, a question with one answer, disconnecting a computer, and a
// photo full size. SheetHost frames them.
import { One } from "one"
import { useEffect, useState } from "react"
import { openSheet, type Sheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Button, Icon, useToast } from "../../ui/index.ts"
import { usePhotoByKey } from "../shell/avatars.tsx"

type Of<T extends Sheet["_tag"]> = Extract<Sheet, { _tag: T }>

const close = () => openSheet(null)

/** A line to copy, and Copy that says Copied for a moment. */
export const CommandBox = ({ text, label }: { text: string; label: string }) => {
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 3000)
    return () => clearTimeout(id)
  }, [copied])
  return (
    <div className="mt-3 flex items-center gap-2 rounded-control bg-field p-2 ps-3">
      <code aria-label={label} dir="ltr" className="min-w-0 flex-1 text-meta wrap-anywhere text-ink select-text">
        {text}
      </code>
      <Button
        className="shrink-0"
        onClick={() =>
          void One.Clipboard.setString(text).then(
            () => {
              setCopied(true)
              toast(t("common.copied"))
            },
            () => toast(t("copyFailed")),
          )
        }
      >
        <Icon name={copied ? "check" : "copy"} size={18} />
        {copied ? t("common.copied") : t("me.copy")}
      </Button>
    </div>
  )
}

/** What happens, then Cancel and the button that does it. */
export const Confirm = ({
  body,
  icon,
  action,
  busy,
  onConfirm,
}: {
  body: string
  icon?: "trash" | "logout"
  action: string
  busy: boolean
  onConfirm: () => void
}) => (
  <div className="flex flex-col gap-4 p-5">
    <p dir="auto" className="m-0 text-sub text-ink-2">
      {body}
    </p>
    <div className="flex justify-end gap-2">
      <Button onClick={close}>{t("common.cancel")}</Button>
      <Button variant="danger" busy={busy} onClick={onConfirm}>
        {icon ? <Icon name={icon} size={18} /> : null}
        {action}
      </Button>
    </div>
  </div>
)

/** Runs a question's call once; closes when it worked, says why when it didn't. */
export const useConfirm = (f: () => Promise<unknown>) => {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = () => {
    if (busy) return
    setBusy(true)
    f()
      .then(close, (e: Error) => toast(e.message))
      .finally(() => setBusy(false))
  }
  return { busy, run }
}

export const ConfirmRevoke = ({ s }: { s: Of<"ConfirmRevoke"> }) => {
  const session = useSession()
  const { busy, run } = useConfirm(() =>
    session.call("connectors.revoke", { connectorId: s.connectorId as never }).then(() =>
      session
        .call("connectors.list", {})
        .then((connectors) => session.update((st) => ({ ...st, connectors })))
        .catch(() => {}),
    ),
  )
  return <Confirm body={t("me.revokeBody")} action={t("me.revoke")} busy={busy} onConfirm={run} />
}

/** A photo, full size. */
export const PhotoView = ({ s }: { s: Of<"PhotoView"> }) => {
  const url = usePhotoByKey(s.key)
  return (
    <div className="flex min-h-60 items-center justify-center bg-stage">
      {url ? (
        <img src={url} alt={s.name} className="max-h-[75vh] w-full object-contain" />
      ) : (
        <p role="status" className="text-sub text-stage-ink">
          {t("common.loading")}
        </p>
      )}
    </div>
  )
}
