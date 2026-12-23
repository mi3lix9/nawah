// Bot settings › Permissions: how much it does alone when I ask (`Bot.runtimeMode`) and when others do
// (`levelCaps.user`, and per Group in ./Groups.tsx), what it asks before whatever that is (`Bot.gates`,
// specs/bot-platform §5), and what I told it to always allow.
import { cappedMode, gatePatch, modelOf, modesHere, modeThatRuns, placesOf } from "@nawah/client"
import { type Bot, effectiveGates, type GateLevel, type Gates, type RuntimeMode } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import type { Session } from "../../../session/session.ts"
import { AlertDialog, cn, useRadios, useToast } from "../../../ui/index.ts"
import { useLoad } from "../../agents/data.ts"
import { openPlace } from "./Groups.tsx"
import { ModeNotes, modeOptions, modeWord, OpenWarning, openWords } from "./modes.tsx"
import {
  Heading,
  LinkRow,
  List,
  NoRows,
  Page,
  PageHead,
  type PageProps,
  PickRow,
  RadioRows,
  rowClass,
  SmallButton,
  Words,
} from "./parts.tsx"
import { trackSave, useSaveBot } from "./save.ts"

const GATES: ReadonlyArray<keyof Gates> = ["sendOutside", "spend", "promise", "outsideCode", "proactivePost"]
const LEVELS: ReadonlyArray<GateLevel> = ["never", "unsure", "always"]

export const loadRules = (session: Session, botId: string) =>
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

const BOTS = "bot"

/** "When others ask": what holds everywhere, then each Group that differs. A Bot of one Group has only that one. */
const Others = ({ bot, load }: { bot: Bot; load: ReturnType<typeof useLoad> }) => {
  const { store } = useSessionState()
  const save = useSaveBot(bot)
  const [raising, setRaising] = useState<RuntimeMode | null>(null)
  const places = placesOf(store, bot.id)
  const cap = bot.levelCaps.user.runtimeMode
  const others = modesHere(store, bot, null).others
  const set = (runtimeMode: RuntimeMode | null) =>
    void save((b) => ({ levelCaps: { ...b.levelCaps, user: { ...b.levelCaps.user, runtimeMode } } }))
  const pick = (v: string) => {
    const next = v === BOTS ? null : (v as RuntimeMode)
    const opens = modesHere(
      store,
      { ...bot, levelCaps: { ...bot.levelCaps, user: { ...bot.levelCaps.user, runtimeMode: next } } },
      null,
    ).others
    if (next !== null && others === "approval-required" && opens !== "approval-required") setRaising(next)
    else set(next)
  }
  if (bot.kind === "me") return <p className="px-1 text-[13px] text-[var(--muted)]">{t("bs.othersMe")}</p>
  const only = bot.kind === "group"
  const shown = (places ?? []).filter((p) => only || p.mode !== null || p.memberMode !== null)
  return (
    <>
      {only && shown.length === 0 ? (
        <NoRows load={places ? null : load} empty={t("bs.placeGone")} />
      ) : (
        <List label={t("bs.whenOthers")}>
          {only ? null : (
            <li>
              <PickRow
                title={modeWord(others)}
                label={t("bs.whenOthers")}
                sub={t(cap === null ? "bs.othersSame" : "bs.othersHint")}
                value={cap ?? BOTS}
                shown={t("bs.change")}
                options={[...modeOptions(store, bot), { value: BOTS, label: t("bs.othersSame"), separated: true }]}
                pick={pick}
              />
            </li>
          )}
          {shown.map((p) => (
            <li key={p.groupId}>
              <LinkRow
                auto
                icon="users"
                title={p.groupName}
                sub={t("bs.forMembers", { mode: modeWord(modesHere(store, bot, p).others) })}
                tag={p.mode !== null || p.memberMode !== null ? t("bs.custom") : null}
                onClick={() => openPlace(bot.id, p.groupId)}
              />
            </li>
          ))}
        </List>
      )}
      {only ? null : <OpenWarning mode={others} group={null} back={() => set("approval-required")} />}
      <AlertDialog
        open={raising !== null}
        onOpenChange={(open) => {
          if (!open) setRaising(null)
        }}
        title={t("bs.open.ask")}
        description={raising ? openWords(raising, null) : ""}
        confirmLabel={t("bs.open.allow")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={() => {
          if (raising) set(raising)
          setRaising(null)
        }}
      />
    </>
  )
}

export const Permissions = ({ bot, titleRef, places }: PageProps & { places: ReturnType<typeof useLoad> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const save = useSaveBot(bot)
  const load = useLoad(bot.id, loadRules)
  const rules = store.rules[bot.id]
  const mode = cappedMode(store, bot.runtimeMode)
  const runs = modeThatRuns(store, bot.runtimeMode, modelOf(store, bot))
  const gates = effectiveGates(bot, mode)
  return (
    <Page>
      <PageHead titleRef={titleRef} title={t("bs.permissions")} lead={t("bs.permissionsLead")} />
      <h4 className="mb-2 text-sm font-semibold">{t("bs.whenMine")}</h4>
      <RadioRows
        label={t("bs.whenMine")}
        value={runs}
        options={modeOptions(store, bot).map(({ value, label }) => ({
          value: value as RuntimeMode,
          title: label,
          sub: t(
            value === "full-access" && bot.gatesFollowMode ? "bs.fullFollows" : `bs.mode.${value as RuntimeMode}Hint`,
          ),
        }))}
        pick={(runtimeMode) => void save({ runtimeMode })}
      />
      <ModeNotes store={store} bot={bot} />
      <Heading>{t("bs.whenOthers")}</Heading>
      <Others bot={bot} load={places} />
      <Heading>{t("bs.gates")}</Heading>
      <List label={t("bs.gates")}>
        {GATES.map((key) => (
          <li key={key} className={cn(rowClass, "flex-wrap gap-y-2")}>
            <span className="flex min-w-[150px] flex-1">
              <Words title={t(`bs.gate.${key}`)} sub={t(`bs.gate.${key}Hint`)} />
            </span>
            <GateLevels
              label={t(`bs.gate.${key}`)}
              value={gates[key]}
              pick={(level) => void save((b) => gatePatch({ ...b, runtimeMode: mode }, key, level))}
            />
          </li>
        ))}
      </List>
      <p className="mt-2 flex flex-wrap items-center gap-x-2 px-1 text-[12.5px] text-[var(--muted)]">
        {t(bot.gatesFollowMode ? "bs.gatesFollow" : "bs.gatesOwn")}
        {bot.gatesFollowMode ? null : (
          <button
            type="button"
            className="rounded-md py-1 text-[var(--accent)] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-[var(--accent)] max-md:min-h-11"
            onClick={() => void save({ gatesFollowMode: true })}
          >
            {t("bs.gatesFollowAgain")}
          </button>
        )}
      </p>
      <Heading hint={rules && rules.length > 0 ? t("botSettings.alwaysHint") : undefined}>{t("bs.always")}</Heading>
      {rules === undefined || rules.length === 0 ? (
        <NoRows load={rules === undefined ? load : null} empty={t("bs.alwaysEmpty")} />
      ) : (
        <List label={t("bs.always")}>
          {rules.map((r) => (
            <li key={r.id} className={rowClass}>
              <Words
                title={
                  <code dir="ltr" className="font-mono text-[13px] [overflow-wrap:anywhere]">
                    {r.pattern ?? r.tool}
                  </code>
                }
                sub={t(
                  r.pattern === null ? "bs.rule.tool" : r.match === "prefix" ? "bs.rule.similar" : "bs.rule.exact",
                )}
              />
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
