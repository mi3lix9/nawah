// Settings › Status: the "Status rules" row under my status, with what's active ("🏢 On site · Hybrid work"),
// Paused, or Off.
import { activeRule, rulesPaused } from "@nawah/client"
import { settingsHref } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn } from "../../ui/index.ts"
import { Chevron, RowLink, Tile } from "../settings/parts.tsx"
import { ruleStatusWords, ruleText } from "./words.ts"

/** What the rules are doing, in a few words. */
export const rulesSummary = (s: ReturnType<typeof useSessionState>["store"]["statusRules"], now: number) => {
  if (s.groups.length === 0 || !s.groups.some((g) => g.enabled)) return t("rules.off")
  if (rulesPaused(s, now)) return t("rules.paused")
  const found = activeRule(s)
  if (!found) return t("rules.on")
  const words = ruleStatusWords(found.rule)
  return ruleText(found.rule) === found.group.name ? words : `${words} · ${found.group.name}`
}

export const RulesRow = ({ current }: { current: boolean }) => {
  const { store } = useSessionState()
  return (
    <RowLink
      href={settingsHref("status-rules")}
      {...(current ? { "aria-current": "page" as const } : {})}
      className={cn(
        "flex min-h-12 items-center gap-3 rounded-xl border border-[var(--rule)] bg-[var(--bg)] px-3 py-2 text-sm shadow-xs transition-colors hover:bg-[var(--hover)] max-md:min-h-[58px] max-md:px-4 max-md:text-[16px]",
        current && "md:bg-[var(--hover)]",
      )}
    >
      <Tile icon="clock" color="#6366f1" size={30} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{t("rules.title")}</span>
        <span dir="auto" className="block truncate text-xs text-[var(--muted)] max-md:text-[13.5px]">
          {rulesSummary(store.statusRules, Date.now())}
        </span>
      </span>
      <Chevron />
    </RowLink>
  )
}
