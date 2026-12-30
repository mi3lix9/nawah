// In the composer's place while my account is suspended: until when, and the way to why.
import { suspension } from "@nawah/client"
import { navigate, settingsHref } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button } from "../../ui/index.ts"
import { Gate } from "../conversation/Gate.tsx"
import { useNow } from "../stories/data.ts"
import { onDay } from "./parts.tsx"

/** My suspension, for as long as it runs. */
export const useSuspension = () => suspension(useSessionState().store, useNow(30_000))

export const SuspendedGate = ({ until }: { until: number }) => (
  <Gate title={t("report.mine.suspend")} text={t("report.strip", { date: onDay(until) })}>
    <Button onClick={() => void navigate(settingsHref("decisions"))}>{t("report.stripWhy")}</Button>
  </Gate>
)
