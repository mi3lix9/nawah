import { tUi } from "@nawah/ui/messages"
import { Icon } from "./Icon.tsx"

export function BotBadge() {
  return (
    <span className="inline-flex items-center gap-0.5 rounded-md bg-[var(--bot-soft)] px-1.5 py-px text-[10px] font-semibold tracking-wide text-[var(--bot)]">
      <Icon name="bot" size={11} />
      {tUi("badge.bot")}
    </span>
  )
}
