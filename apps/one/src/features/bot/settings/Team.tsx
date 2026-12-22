// Bot settings › Working with Bots (specs/bot-platform §4): who may ask it, what it helps with (its role, which other
// Bots read), whom it may ask, and where a run stops and asks you.
import { type AskAccess, MAX_ROLE_LENGTH, type TeamLimits } from "@nawah/contracts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Icon, Textarea } from "../../../ui/index.ts"
import { loadRoster, useLoad } from "../../agents/data.ts"
import { BotAvatar } from "../../shell/avatars.tsx"
import {
  KeptNote,
  Heading,
  List,
  More,
  NoRows,
  Page,
  PageHead,
  type PageProps,
  PickRow,
  RadioRows,
  rowClass,
  Words,
} from "./parts.tsx"
import { useSaveBot, useSavedText } from "./save.ts"

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

export const Team = ({ bot, titleRef }: PageProps) => {
  const { store } = useSessionState()
  const save = useSaveBot(bot)
  const load = useLoad(bot.id, loadRoster)
  const roster = store.rosters[bot.id]
  const role = useSavedText({
    key: `${bot.id}:role`,
    saved: bot.role,
    save: (v) => save({ role: v }),
    clean: (s) => s.trim(),
  })
  const limit = (key: keyof TeamLimits, from: number, to: number, title: string) => (
    <li>
      <PickRow
        title={title}
        value={String(bot.teamLimits[key])}
        options={range(from, to).map((n) => ({ value: String(n), label: String(n) }))}
        pick={(v) => void save((b) => ({ teamLimits: { ...b.teamLimits, [key]: Number(v) } }))}
      />
    </li>
  )
  return (
    <Page>
      <PageHead titleRef={titleRef} title={t("bs.team")} lead={t("bs.teamLead")} />
      <div className="mb-4 grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl bg-[var(--surface-2)] p-3.5 text-center text-[13px]">
        <span className="flex flex-col items-center gap-1">
          <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-[var(--rule-strong)] text-[var(--ink)]">
            <Icon name="bot" size={18} />
          </span>
          <span className="font-semibold">{t("bs.otherBot")}</span>
          <span className="text-xs text-[var(--muted)]">{t("bs.otherBotHint")}</span>
        </span>
        <span className="flex max-w-32 flex-col items-center text-[var(--accent)]">
          <Icon name="chevronRight" size={18} className="rtl:-scale-x-100" />
          <span dir="ltr" className="max-w-full truncate text-xs">
            @{bot.handle}
          </span>
        </span>
        <span className="flex min-w-0 flex-col items-center gap-1">
          <BotAvatar bot={bot} size={34} />
          <span dir="auto" className="max-w-full truncate font-semibold">
            {bot.displayName}
          </span>
          <span className="text-xs text-[var(--muted)]">{t("bs.thisBotHint")}</span>
        </span>
      </div>
      <h4 className="mb-2 text-sm font-semibold">{t("bs.whoAsks")}</h4>
      <RadioRows
        label={t("bs.whoAsks")}
        value={bot.askAccess}
        options={(["none", "mine", "group"] as const).map((v) => ({
          value: v,
          title: t(`bs.ask.${v}`),
          sub: t(`bs.ask.${v}Hint`),
        }))}
        pick={(askAccess: AskAccess) => void save({ askAccess })}
      />
      <Heading>{t("bs.role")}</Heading>
      <KeptNote field={role} />
      <Textarea
        dir="auto"
        rows={2}
        maxLength={MAX_ROLE_LENGTH}
        aria-label={t("bs.role")}
        placeholder={t("ag.rolePlaceholder")}
        value={role.value}
        onChange={(e) => role.set(e.currentTarget.value)}
        onBlur={() => void role.commit()}
      />
      <p className="mt-1 text-[12.5px] text-[var(--muted)]">
        {t("bs.roleHint")}
        {role.value.length > MAX_ROLE_LENGTH * 0.9 ? (
          <span className="tabular-nums"> {t("recipe.chars", { count: role.value.length, max: MAX_ROLE_LENGTH })}</span>
        ) : null}
      </p>
      <Heading>{t("bs.mayAsk")}</Heading>
      {roster === undefined || roster.length === 0 ? (
        <NoRows load={roster === undefined ? load : null} empty={t("ag.rosterEmpty")} />
      ) : (
        <List label={t("bs.mayAsk")}>
          {roster.map((r) => {
            const other = store.bots.find((b) => b.bot.id === r.botId)?.bot
            return (
              <li key={r.botId} className={rowClass}>
                {other ? <BotAvatar bot={other} size={32} /> : null}
                <Words auto title={r.displayName} sub={<span dir="auto">{r.role || t("ag.noRole")}</span>} />
              </li>
            )
          })}
        </List>
      )}
      <More title={t("bs.limits")}>
        <List>
          {limit("steps", 2, 40, t("bs.limitSteps"))}
          {limit("botsPerMessage", 1, 5, t("bs.limitBots"))}
          {limit("pingPong", 1, 10, t("bs.limitRounds"))}
        </List>
      </More>
    </Page>
  )
}
