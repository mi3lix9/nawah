// Bot settings › Permissions: how much it does alone (`Bot.runtimeMode`), what it asks before whatever that is
// (`Bot.gates`, specs/bot-platform §5), and what I told it to always allow.
import { allowedModes, cappedMode } from "@nawah/client"
import type { GateLevel, Gates } from "@nawah/contracts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import type { Session } from "../../../session/session.ts"
import { useSession } from "../../../session/provider.tsx"
import { cn, useRadios, useToast } from "../../../ui/index.ts"
import { useLoad } from "../../agents/data.ts"
import { modeLimitNote, modeNote } from "../../new/BotFields.tsx"
import {
  Heading,
  List,
  NoRows,
  Note,
  Page,
  PageHead,
  type PageProps,
  RadioRows,
  rowClass,
  SmallButton,
  Words,
} from "./parts.tsx"
import { trackSave, useSaveBot } from "./save.ts"

const GATES: ReadonlyArray<keyof Gates> = ["sendOutside", "spend", "promise", "outsideCode", "proactivePost"]
const LEVELS: ReadonlyArray<GateLevel> = ["never", "unsure", "always"]

const loadRules = (session: Session, botId: string) =>
  session
    .call("approvals.rules", { botId: botId as never })
    .then((rules) => session.update((s) => ({ ...s, rules: { ...s.rules, [botId]: rules } })))

const GateLevels = ({ label, value, pick }: { label: string; value: GateLevel; pick: (v: GateLevel) => void }) => {
  const radio = useRadios(LEVELS, value, pick)
  return (
    <span
      role="radiogroup"
      aria-label={label}
      className="flex shrink-0 gap-0.5 rounded-[9px] bg-[var(--surface-2)] p-[3px] max-md:w-full"
    >
      {LEVELS.map((level, i) => (
        <button
          key={level}
          {...radio(i)}
          className={cn(
            "inline-flex min-h-7 items-center justify-center rounded-[7px] px-2.5 text-[12.5px] whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] max-md:min-h-11 max-md:flex-1 max-md:px-1",
            level === value ? "bg-[var(--bg)] font-semibold shadow-xs" : "text-[var(--ink-2)] hover:bg-[var(--hover)]",
          )}
        >
          {t(`bs.gateLevel.${level}`)}
        </button>
      ))}
    </span>
  )
}

export const Permissions = ({ bot, titleRef }: PageProps) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const save = useSaveBot(bot)
  const load = useLoad(bot.id, loadRules)
  const rules = store.rules[bot.id]
  const mode = cappedMode(store, bot.runtimeMode)
  const limit = modeLimitNote(store, "bs.mode")
  const note = modeNote(store, bot.connectorId, mode, bot.model)
  return (
    <Page>
      <PageHead titleRef={titleRef} title={t("bs.permissions")} lead={t("bs.permissionsLead")} />
      <RadioRows
        label={t("bs.permissions")}
        value={mode}
        options={allowedModes(store).map((m) => ({ value: m, title: t(`bs.mode.${m}`), sub: t(`bs.mode.${m}Hint`) }))}
        pick={(runtimeMode) => void save({ runtimeMode })}
      />
      {limit ? <p className="mt-2 px-1 text-xs text-[var(--muted)]">{limit}</p> : null}
      {note ? (
        <div className="mt-2.5">
          <Note>{note}</Note>
        </div>
      ) : null}
      <Heading>{t("bs.gates")}</Heading>
      <List label={t("bs.gates")}>
        {GATES.map((key) => (
          <li key={key} className={cn(rowClass, "flex-wrap gap-y-2")}>
            <span className="flex min-w-[150px] flex-1">
              <Words title={t(`bs.gate.${key}`)} sub={t(`bs.gate.${key}Hint`)} />
            </span>
            <GateLevels
              label={t(`bs.gate.${key}`)}
              value={bot.gates[key]}
              pick={(level) => void save((b) => ({ gates: { ...b.gates, [key]: level } }))}
            />
          </li>
        ))}
      </List>
      <Heading hint={rules && rules.length > 0 ? t("botSettings.alwaysHint") : undefined}>{t("bs.always")}</Heading>
      {rules === undefined || rules.length === 0 ? (
        <NoRows load={rules === undefined ? load : null} empty={t("bs.alwaysEmpty")} />
      ) : (
        <List label={t("bs.always")}>
          {rules.map((r) => (
            <li key={r.id} className={rowClass}>
              <span className="rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-xs">{r.tool}</span>
              {r.pattern ? (
                <code dir="ltr" className="min-w-0 flex-1 truncate text-start font-mono text-xs">
                  {r.pattern}
                </code>
              ) : (
                <span className="min-w-0 flex-1 text-xs text-[var(--muted)]">{t("botSettings.any")}</span>
              )}
              <SmallButton
                label={t("botSettings.removeRule", { tool: r.tool, pattern: r.pattern ?? "" }).trim()}
                onClick={() =>
                  void trackSave(bot.id, session.call("approvals.removeRule", { ruleId: r.id }))
                    .then(() => loadRules(session, bot.id))
                    .catch((e: Error) => toast(e.message))
                }
              >
                {t("common.remove")}
              </SmallButton>
            </li>
          ))}
        </List>
      )}
    </Page>
  )
}
