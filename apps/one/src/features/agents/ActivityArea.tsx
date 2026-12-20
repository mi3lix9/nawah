// Bot settings → Activity, top half (specs/bot-platform §2 "Activity area"): what the Bot runs now, what is
// scheduled next, its recent automation runs and its team runs. The turns other people started follow below it.
import { momentWords, teamRunBots } from "@nawah/client"
import type { Bot } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn } from "../../ui/index.ts"
import { botById } from "../bot/access.tsx"
import { loadActivityArea, useLoad } from "./data.ts"
import { OUTCOME_CLASS, outcomeWords, rowClass, SectionTitle, triggerEmoji } from "./parts.tsx"

const when = (at: number) =>
  new Date(at).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })

export const ActivityArea = ({ bot }: { bot: Bot }) => {
  const { store } = useSessionState()
  useLoad(bot.id, loadActivityArea)
  const a = store.agentActivity[bot.id]
  if (!a) return null
  const byId = Object.fromEntries((store.automations[bot.id] ?? []).map((x) => [x.id, x]))
  const names = Object.fromEntries(Object.values(byId).map((x) => [x.id, x.name]))
  const now = Date.now()
  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-2">
        <SectionTitle title={t("ag.running")} />
        {a.running.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">{t("ag.nothingRunning")}</p>
        ) : (
          <ul className={rowClass}>
            {a.running.map((r) => (
              <li key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[var(--accent)]" />
                <span className="min-w-0 flex-1 truncate">{names[r.automationId] ?? r.reason}</span>
                <span className="text-xs text-[var(--muted)]">{r.reason}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-2">
        <SectionTitle title={t("ag.upcoming")} />
        {a.upcoming.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">{t("ag.nothingUpcoming")}</p>
        ) : (
          <ul className={rowClass}>
            {a.upcoming.slice(0, 5).map((u) => (
              <li key={u.automationId} className="flex items-center gap-2 px-3 py-2 text-sm">
                <span aria-hidden="true">{byId[u.automationId] ? triggerEmoji(byId[u.automationId]!) : "⏰"}</span>
                <span dir="auto" className="min-w-0 flex-1 truncate">
                  {u.name}
                </span>
                <span className="shrink-0 text-xs text-[var(--muted)]">{momentWords(u.at, now)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {a.teamRuns.length > 0 ? (
        <section className="flex flex-col gap-2">
          <SectionTitle title={t("ag.teamRuns")} />
          <ul className={rowClass}>
            {a.teamRuns.map((r) => (
              <li key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">
                  {teamRunBots(r)
                    .map((id) => botById(store, id)?.displayName ?? "?")
                    .join(" → ")}
                </span>
                <span className="shrink-0 text-xs text-[var(--muted)]">
                  {t(`ag.run.${r.state}`)} · {t("ag.stepOf", { n: r.steps.length, max: r.maxSteps })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="flex flex-col gap-2">
        <SectionTitle title={t("ag.recent")} />
        {a.recent.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">{t("ag.noRuns")}</p>
        ) : (
          <ul className={rowClass}>
            {a.recent.slice(0, 8).map((r) => (
              <li key={r.id} className="flex items-baseline gap-2 px-3 py-2 text-xs">
                <span className={cn("w-16 shrink-0 font-medium", OUTCOME_CLASS[r.outcome])}>
                  {outcomeWords(r.outcome)}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium text-[var(--ink)]">{names[r.automationId] ?? r.reason}</span>
                  {r.summary ? <span className="text-[var(--muted)]">{` · ${r.summary}`}</span> : null}
                </span>
                <span className="shrink-0 tabular-nums text-[var(--muted)]">{when(r.startedAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <h3 className="border-t border-[var(--rule)] pt-4 text-sm font-semibold">{t("ag.othersTurns")}</h3>
    </div>
  )
}
