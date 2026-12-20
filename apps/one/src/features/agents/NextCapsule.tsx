// Under a Bot chat's header, for its owner: what the Bot will do next on its own ("⏰ Weekdays 9:00 · Morning
// briefing") and how many follow-ups it set itself. Tapping opens Bot settings → Automations.
import { nextAutomation, sameId, triggerWords } from "@nawah/client"
import type { Bot } from "@nawah/contracts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { loadAutomations, useLoad } from "./data.ts"
import { triggerEmoji } from "./parts.tsx"

export const NextCapsule = ({ bot }: { bot: Bot }) => {
  const { store } = useSessionState()
  const mine = sameId(bot.ownerId, store.me?.person.id)
  useLoad(mine ? bot.id : null, loadAutomations)
  const list = store.automations[bot.id] ?? []
  const next = nextAutomation(list.filter((a) => a.createdBy === "owner" && a.when._tag !== "check-in"))
  const followUps = list.filter((a) => a.createdBy === "bot" && a.enabled).length
  if (!mine || (!next && followUps === 0)) return null
  const open = () => openSheet({ _tag: "BotSettings", botId: bot.id, tab: "automations" })
  const pill =
    "glass inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] text-[var(--ink-2)] hover:text-[var(--ink)]"
  return (
    <div data-next-capsule="" className="flex min-w-0 flex-wrap items-center justify-center gap-1.5 px-3 pt-1.5">
      {next ? (
        <button type="button" className={pill} onClick={open} aria-label={t("ag.nextAria", { name: next.name })}>
          <span aria-hidden="true">{triggerEmoji(next)}</span>
          <span className="truncate">{`${triggerWords(next.when)} · ${next.name}`}</span>
        </button>
      ) : null}
      {followUps > 0 ? (
        <button type="button" className={pill} onClick={open}>
          <span aria-hidden="true">🔁</span>
          {t("ag.followUps", { count: followUps })}
        </button>
      ) : null}
    </div>
  )
}
