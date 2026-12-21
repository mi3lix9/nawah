// Bot settings → Automations (specs/bot-platform §3): how much the Bot may do unasked, its automations with a
// switch each, Bot-made ones marked "by <Bot>", and per automation its run history, Run now and Edit.
import { momentWords, targetWords, triggerWords } from "@nawah/client"
import type { Automation, AutomationDraft, Bot } from "@nawah/contracts"
import { useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, Switch, useToast } from "../../ui/index.ts"
import { Segmented } from "../bot/access.tsx"
import { loadAutomations, loadRuns, patchAgent, saveAutomation, useLoad } from "./data.ts"
import { Empty, OUTCOME_CLASS, outcomeWords, rowClass, SectionTitle, triggerEmoji } from "./parts.tsx"

/** The editable part of a saved automation. */
export const draftOf = (a: Automation): AutomationDraft => ({
  name: a.name,
  enabled: a.enabled,
  when: a.when,
  prompt: a.prompt,
  target: a.target,
  activeHours: a.activeHours,
  timeZone: a.timeZone,
  thread: a.thread,
  skipIfNothingNew: a.skipIfNothingNew,
})

/** "Weekdays 9:00 · Bot chat · next tomorrow 9:00". */
export const automationLine = (a: Automation, now: number = Date.now()) =>
  [
    triggerWords(a.when, now),
    targetWords(a.target),
    a.nextAt !== null && a.when._tag !== "once" ? t("ag.next", { when: momentWords(a.nextAt, now) }) : null,
  ]
    .filter(Boolean)
    .join(" · ")

const Runs = ({ automation: a }: { automation: Automation }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  useLoad(a.id, (s, id) => loadRuns(s, id).catch(() => {}))
  const runs = store.automationRuns[a.id] ?? []
  return (
    <div className="flex flex-col gap-2 border-t border-[var(--rule)] bg-[var(--surface-2)]/50 px-3 py-3">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          className="h-8 px-2.5 text-xs"
          onClick={() =>
            session.call("automations.runNow", { id: a.id }).then(
              () => toast(t("ag.started")),
              (e: Error) => toast(e.message),
            )
          }
        >
          <Icon name="send" size={14} />
          {t("ag.runNow")}
        </Button>
        <Button
          variant="secondary"
          className="h-8 px-2.5 text-xs"
          onClick={() => openSheet({ _tag: "EditAutomation", botId: a.botId, automationId: a.id })}
        >
          <Icon name="edit" size={14} />
          {t("ag.edit")}
        </Button>
      </div>
      <h4 className="text-xs font-medium text-[var(--muted)]">{t("ag.history")}</h4>
      {runs.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">{t("ag.noRuns")}</p>
      ) : (
        <ol className="flex flex-col gap-1.5">
          {runs.slice(0, 8).map((r) => (
            <li key={r.id} className="flex items-baseline gap-2 text-xs">
              <span className={cn("w-16 shrink-0 font-medium", OUTCOME_CLASS[r.outcome])}>
                {outcomeWords(r.outcome)}
              </span>
              <span className="min-w-0 flex-1 truncate text-[var(--ink-2)]" dir="auto">
                {r.summary ?? r.reason}
              </span>
              <span className="shrink-0 tabular-nums text-[var(--muted)]">
                {new Date(r.startedAt).toLocaleString(undefined, {
                  weekday: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

const Row = ({ automation: a, bot }: { automation: Automation; bot: Bot }) => {
  const session = useSession()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const toggle = (enabled: boolean) => {
    saveAutomation(session, a.botId, a.id, { ...draftOf(a), enabled }).catch((e: Error) => toast(e.message))
  }
  return (
    <li className="flex flex-col">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <button
          type="button"
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-3 text-start"
          onClick={() => setOpen((o) => !o)}
        >
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-base"
          >
            {triggerEmoji(a)}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-center gap-2">
              <span dir="auto" className={cn("truncate text-sm font-medium", !a.enabled && "text-[var(--muted)]")}>
                {a.name}
              </span>
              {a.createdBy === "bot" ? (
                <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-1.5 text-[11px] leading-[18px] font-medium text-[var(--accent)]">
                  {t("ag.byBot", { name: bot.displayName })}
                </span>
              ) : null}
            </span>
            <span className="truncate text-xs text-[var(--muted)]">{automationLine(a)}</span>
            {a.failures > 0 ? (
              <span className="text-xs text-[var(--danger)]">{t("ag.failures", { count: a.failures })}</span>
            ) : null}
          </span>
          <Icon
            name={open ? "chevronDown" : "chevronRight"}
            size={16}
            className="shrink-0 text-[var(--muted)] rtl:-scale-x-100"
          />
        </button>
        <Switch label={t("ag.enabled", { name: a.name })} checked={a.enabled} onCheckedChange={toggle} />
      </div>
      {open ? <Runs automation={a} /> : null}
    </li>
  )
}

export const AutomationsTab = ({ bot }: { bot: Bot }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  useLoad(bot.id, loadAutomations)
  const list = store.automations[bot.id]
  return (
    <div className="flex flex-col gap-6 p-5">
      <section className="flex flex-col gap-2">
        <Segmented
          label={t("ag.initiative")}
          value={bot.initiative}
          options={(["off", "schedules", "full"] as const).map((v) => ({ value: v, label: t(`ag.initiative.${v}`) }))}
          pick={(v) =>
            patchAgent(session, bot, { initiative: v as Bot["initiative"] }).catch((e: Error) => toast(e.message))
          }
        />
        <p className="text-xs text-[var(--muted)]">{t(`ag.initiative.${bot.initiative}Hint`)}</p>
      </section>
      <section className="flex flex-col gap-3">
        <SectionTitle
          title={t("ag.automations")}
          hint={t("ag.automationsHint", { name: bot.displayName })}
          end={
            <Button
              variant="primary"
              className="h-8 shrink-0 px-3 text-xs"
              onClick={() => openSheet({ _tag: "EditAutomation", botId: bot.id, automationId: null })}
            >
              <Icon name="plus" size={14} />
              {t("ag.new")}
            </Button>
          }
        />
        {list === undefined ? (
          <p className="text-sm text-[var(--muted)]">{t("common.loading")}</p>
        ) : list.length === 0 ? (
          <Empty icon="clock" text={t("ag.empty")} />
        ) : (
          <ul aria-label={t("ag.automations")} className={rowClass}>
            {list.map((a) => (
              <Row key={a.id} automation={a} bot={bot} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
