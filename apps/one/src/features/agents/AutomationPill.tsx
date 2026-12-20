// The system line an automation run leaves (specs/bot-platform §3): "⏰ Morning briefing · 9:00" where its reply
// threads under, and a faint "✓ Checked 11:00 · nothing new" for a quiet run.
import { AUTOMATION_QUIET_REF, AUTOMATION_RUN_REF, timeLabel } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { cn } from "../../ui/index.ts"

export const isAutomationPill = (m: Message) =>
  m.kind === "system" && (m.ref === AUTOMATION_RUN_REF || m.ref === AUTOMATION_QUIET_REF)

export const AutomationPill = ({ m }: { m: Message }) => {
  const quiet = m.ref === AUTOMATION_QUIET_REF
  return (
    <li
      data-message-id={m.id}
      data-automation-pill={quiet ? "quiet" : "run"}
      className="flex justify-center px-4 py-1.5"
    >
      <span
        className={cn(
          "glass inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs",
          quiet ? "text-[var(--muted)] opacity-80" : "font-medium text-[var(--ink-2)]",
        )}
      >
        <span aria-hidden="true">{quiet ? "✓" : "⏰"}</span>
        <span dir="auto" className="truncate">
          {quiet ? t("ag.quietRun", { time: timeLabel(m.createdAt) }) : `${m.body} · ${timeLabel(m.createdAt)}`}
        </span>
      </span>
    </li>
  )
}
