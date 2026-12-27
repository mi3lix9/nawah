import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"

/** Over the composer while the connection is gone; what waits goes by itself once it is back (composer/Outbox.tsx). */
export const OfflineNote = () => {
  const { connection } = useSessionState()
  if (connection !== "offline") return null
  return (
    <div role="status" className="glass mx-3 mb-2 flex min-h-13 items-center gap-3 rounded-card px-4 py-2">
      <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-pill bg-warn" />
      <span className="flex min-w-0 flex-1 flex-col text-sub">
        <b className="font-semibold">{t("talk.offlineTitle")}</b>
        <span className="text-ink-2">{t("talk.offlineText")}</span>
      </span>
    </div>
  )
}
