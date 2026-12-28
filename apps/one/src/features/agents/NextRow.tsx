// What a Bot does next by itself, for its owner: "Next: Morning briefing, weekdays 9:00". A tap opens its automatic tasks.
import { nextAutomation, sameId, triggerWords } from "@nawah/client"
import type { Bot } from "@nawah/contracts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon } from "../../ui/index.ts"
import { pressRow, ringInside } from "../../ui/press.ts"
import { loadAutomations, useLoad } from "./data.ts"

export const NextRow = ({ bot }: { bot: Bot }) => {
  const { store } = useSessionState()
  const mine = sameId(bot.ownerId, store.me?.person.id)
  useLoad(mine ? bot.id : null, loadAutomations)
  const list = store.automations[bot.id] ?? []
  const next = nextAutomation(list.filter((a) => a.createdBy === "owner" && a.when._tag !== "check-in"))
  const followUps = list.filter((a) => a.createdBy === "bot" && a.enabled).length
  if (!mine || (!next && followUps === 0)) return null
  return (
    <button
      type="button"
      data-next=""
      className={cn(
        "flex min-h-hit w-full items-center gap-2 border-t border-glass-border px-3 text-start text-meta text-ink-2 first:border-t-0",
        pressRow,
        ringInside,
      )}
      onClick={() => openSheet({ _tag: "BotSettings", botId: bot.id, tab: "tasks" })}
    >
      <Icon name="clock" size={18} />
      <span className="min-w-0 flex-1 truncate">
        {[
          next ? t("chat.next", { name: iso(next.name), when: triggerWords(next.when) }) : null,
          followUps > 0 ? t("ag.followUps", { count: followUps }) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      <Icon name="chevronRight" size={18} className="text-muted rtl:-scale-x-100" />
    </button>
  )
}
