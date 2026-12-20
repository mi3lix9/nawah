// Bot settings → Team (specs/bot-platform §4): its role as a routing rule, which Bots may ask it, the Bots it may
// ask (its roster), and the limits of a run it starts.
import type { AskAccess, Bot, TeamLimits } from "@nawah/contracts"
import { MAX_ROLE_LENGTH } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Select, Textarea, useToast } from "../../ui/index.ts"
import { Segmented } from "../bot/access.tsx"
import { BotAvatar } from "../shell/avatars.tsx"
import { loadRoster, patchAgent, useLoad } from "./data.ts"
import { Empty, rowClass, SectionTitle } from "./parts.tsx"

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

export const TeamTab = ({ bot }: { bot: Bot }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [role, setRole] = useState(bot.role)
  useLoad(bot.id, loadRoster)
  const roster = store.rosters[bot.id]
  const change = (patch: Parameters<typeof patchAgent>[2]) =>
    patchAgent(session, bot, patch).then(
      () => void loadRoster(session, bot.id),
      (e: Error) => toast(e.message),
    )
  const limit = (key: keyof TeamLimits, value: number) => change({ teamLimits: { ...bot.teamLimits, [key]: value } })
  return (
    <div className="flex flex-col gap-6 p-5">
      <section className="flex flex-col gap-2">
        <SectionTitle title={t("ag.role")} hint={t("ag.roleHint")} />
        <Textarea
          dir="auto"
          rows={3}
          maxLength={MAX_ROLE_LENGTH}
          aria-label={t("ag.role")}
          placeholder={t("ag.rolePlaceholder")}
          value={role}
          onChange={(e) => setRole(e.currentTarget.value)}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-[var(--muted)] tabular-nums">{`${role.length} / ${MAX_ROLE_LENGTH}`}</span>
          <Button
            variant="primary"
            className="h-8 px-3 text-xs"
            disabled={role === bot.role}
            onClick={() => void change({ role: role.trim() })}
          >
            {t("common.save")}
          </Button>
        </div>
      </section>
      <section className="flex flex-col gap-2">
        <Segmented
          label={t("ag.whoMayAsk", { name: bot.displayName })}
          value={bot.askAccess}
          options={(["none", "mine", "group"] as const).map((v) => ({ value: v, label: t(`ag.ask.${v}`) }))}
          pick={(v) => void change({ askAccess: v as AskAccess })}
        />
        <p className="text-xs text-[var(--muted)]">{t(`ag.ask.${bot.askAccess}Hint`)}</p>
      </section>
      <section className="flex flex-col gap-2">
        <SectionTitle title={t("ag.mayAsk", { name: bot.displayName })} hint={t("ag.mayAskHint")} />
        {roster === undefined ? (
          <p className="text-sm text-[var(--muted)]">{t("common.loading")}</p>
        ) : roster.length === 0 ? (
          <Empty icon="bot" text={t("ag.rosterEmpty")} />
        ) : (
          <ul className={rowClass}>
            {roster.map((r) => {
              const other = store.bots.find((b) => b.bot.id === r.botId)?.bot
              return (
                <li key={r.botId} className="flex items-center gap-3 px-3 py-2.5">
                  {other ? <BotAvatar bot={other} size={32} /> : null}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">
                      {r.displayName} <span className="font-normal text-[var(--muted)]">{`@${r.handle}`}</span>
                    </span>
                    <span dir="auto" className="line-clamp-2 text-xs text-[var(--muted)]">
                      {r.role || t("ag.noRole")}
                    </span>
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-3">
        <SectionTitle title={t("ag.limitsPerRun")} hint={t("ag.limitsHint")} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Select
            label={t("ag.steps")}
            value={String(bot.teamLimits.steps)}
            options={range(2, 40).map((n) => ({ value: String(n), label: t("ag.stepsN", { count: n }) }))}
            onPick={(v) => void limit("steps", Number(v))}
          />
          <Select
            label={t("ag.botsPerMessage")}
            value={String(bot.teamLimits.botsPerMessage)}
            options={range(1, 5).map((n) => ({ value: String(n), label: t("ag.botsN", { count: n }) }))}
            onPick={(v) => void limit("botsPerMessage", Number(v))}
          />
          <Select
            label={t("ag.pingPong")}
            value={String(bot.teamLimits.pingPong)}
            options={range(1, 10).map((n) => ({ value: String(n), label: t("ag.roundsN", { count: n }) }))}
            onPick={(v) => void limit("pingPong", Number(v))}
          />
        </div>
      </section>
    </div>
  )
}
