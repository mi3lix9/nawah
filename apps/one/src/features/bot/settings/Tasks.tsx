// Bot settings › Automatic tasks: what the Bot does without being asked. Each task in a sentence with how it went and
// a switch, ideas to start from, and how much the Bot may do by itself (`Bot.initiative`, as two switches). "New task"
// opens its starting points; a task opens in ./TaskEditor.tsx.
import { ringInside } from "../../../ui/press.ts"
import {
  initiativeSwitches,
  taskBlock,
  taskLine,
  taskMoment,
  type TaskPreset,
  upsertAutomation,
  withTasksOn,
} from "@nawah/client"
import type { Automation, AutomationTrigger, Bot, Initiative } from "@nawah/contracts"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, cn, Icon, type IconName, useToast } from "../../../ui/index.ts"
import { draftOf, saveAutomation, type useLoad } from "../../agents/data.ts"
import { OUTCOME_CLASS, useBotPlaces } from "../../agents/parts.tsx"
import {
  Heading,
  List,
  NoRows,
  Note,
  Page,
  PageHead,
  type PageProps,
  RowSwitch,
  SmallButton,
  SwitchRow,
} from "./parts.tsx"
import { trackSave, useSaveBot } from "./save.ts"

export const TASK_ICONS: Record<AutomationTrigger["_tag"], IconName> = {
  weekly: "sun",
  interval: "clock",
  once: "bell",
  "check-in": "eye",
  event: "users",
  webhook: "link",
  connection: "link",
}

const PRESET_ICONS: Record<TaskPreset, IconName> = {
  summary: "sun",
  remind: "bell",
  watch: "eye",
  event: "users",
  app: "link",
  blank: "edit",
}

/** Starting points as cards; each opens the editor with its draft. */
export const PresetCards = ({ botId, presets }: { botId: string; presets: ReadonlyArray<TaskPreset> }) => (
  <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 max-md:grid-cols-1">
    {presets.map((preset) => (
      <li key={preset} className="flex">
        <button
          type="button"
          data-preset={preset}
          className={cn(
            "flex min-h-row w-full items-center gap-3 rounded-card bg-surface-2 px-4 py-2 text-start",
            ringInside,
          )}
          onClick={() =>
            openSheet({ _tag: "BotSettings", botId, tab: "tasks", task: { _tag: "edit", id: null, preset } })
          }
        >
          <Icon name={PRESET_ICONS[preset]} size={22} className="text-ink-2" />
          <span className="flex min-w-0 flex-col text-sub">
            <span className="font-semibold">{t(`bs.preset.${preset}`)}</span>
            <span className="text-meta text-muted">{t(`bs.preset.${preset}Hint`)}</span>
          </span>
        </button>
      </li>
    ))}
  </ul>
)

export const TaskPicker = ({ bot, titleRef }: PageProps) => (
  <Page>
    <PageHead titleRef={titleRef} title={t("bs.pick")} lead={t("bs.pickLead")} />
    <PresetCards botId={bot.id} presets={["summary", "remind", "watch", "event", "app", "blank"]} />
  </Page>
)

/** "Posted today at 9:00. Next tomorrow at 9:00", or why it won't run. */
const HowItGoes = ({ a, bot }: { a: Automation; bot: Bot }) => {
  const block = a.enabled ? taskBlock(bot, { kind: a.when._tag, createdBy: a.createdBy }) : null
  // "off" and "paused" stop every task and are said once, over the list.
  if (block === "full") return <span className="text-warn">{t("bs.taskNeedsFull")}</span>
  const next =
    a.enabled && block === null && a.nextAt !== null ? t("bs.taskNext", { when: taskMoment(a.nextAt) }) : null
  return (
    <>
      {a.lastOutcome !== null && a.lastRunAt !== null ? (
        <span className={OUTCOME_CLASS[a.lastOutcome]}>
          {t("bs.taskLast", { outcome: t(`ag.outcome.${a.lastOutcome}`), when: taskMoment(a.lastRunAt) })}
        </span>
      ) : (
        <span>{t("bs.taskNever")}</span>
      )}
      {next ? ` ${next}` : null}
      {a.failures > 0 ? <span className="block text-danger">{t("ag.failures", { count: a.failures })}</span> : null}
    </>
  )
}

export const Tasks = ({
  bot,
  titleRef,
  load,
  lastInitiative,
}: PageProps & {
  load: ReturnType<typeof useLoad>
  /** Its level before tasks were switched off, while Bot settings are open. */
  lastInitiative: { current: Initiative | null }
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const save = useSaveBot(bot)
  const { names } = useBotPlaces(bot.id)
  const list = store.automations[bot.id]
  const { tasks, followUps } = initiativeSwitches(bot.initiative)
  if (tasks) lastInitiative.current = bot.initiative
  const runTasks = (on: boolean) => void save({ initiative: withTasksOn(on, lastInitiative.current) })
  const toggle = (a: Automation, enabled: boolean) => {
    session.update((s) => upsertAutomation(s, { ...a, enabled }))
    trackSave(bot.id, saveAutomation(session, bot.id, a.id, { ...draftOf(a), enabled })).catch((e: Error) => {
      session.update((s) => upsertAutomation(s, a))
      toast(e.message)
    })
  }
  return (
    <Page>
      <PageHead
        titleRef={titleRef}
        title={t("bs.tasks")}
        lead={t("bs.tasksLead", { name: iso(bot.displayName) })}
        action={
          <Button
            variant="main"
            onClick={() => openSheet({ _tag: "BotSettings", botId: bot.id, tab: "tasks", task: { _tag: "pick" } })}
          >
            <Icon name="plus" size={18} />
            {t("bs.newTask")}
          </Button>
        }
      />
      {bot.paused || !tasks ? (
        <div className="mb-3">
          <Note
            action={
              <SmallButton onClick={() => (bot.paused ? void save({ paused: false }) : runTasks(true))}>
                {t("bs.turnOn")}
              </SmallButton>
            }
          >
            {bot.paused ? t("bs.tasksPaused", { name: iso(bot.displayName) }) : t("bs.tasksOff")}
          </Note>
        </div>
      ) : null}
      {list === undefined || list.length === 0 ? (
        <NoRows load={list === undefined ? load : null} empty={t("bs.tasksEmpty")} />
      ) : (
        <List label={t("bs.tasks")}>
          {list.map((a) => (
            <li key={a.id} className="flex items-center gap-1 pe-2">
              <button
                type="button"
                className={cn("flex min-w-0 flex-1 items-center gap-3 py-2.5 ps-4 text-start text-name", ringInside)}
                onClick={() =>
                  openSheet({ _tag: "BotSettings", botId: bot.id, tab: "tasks", task: { _tag: "edit", id: a.id } })
                }
              >
                <Icon name={TASK_ICONS[a.when._tag]} size={22} className="text-ink-2" />
                <span className={cn("flex min-w-0 flex-1 flex-col", !(a.enabled && tasks) && "opacity-60")}>
                  <span className="flex flex-wrap items-center gap-x-2">
                    <span dir="auto" className="wrap-anywhere">
                      {a.name}
                    </span>
                    {a.createdBy === "bot" ? (
                      <span className="text-meta text-muted">{t("ag.byBot", { name: iso(bot.displayName) })}</span>
                    ) : null}
                  </span>
                  <span className="text-meta text-muted">{taskLine(a, names)}</span>
                  <span className="text-meta text-muted">
                    <HowItGoes a={a} bot={bot} />
                  </span>
                </span>
              </button>
              <RowSwitch label={t("ag.enabled", { name: a.name })} on={a.enabled} set={(on) => toggle(a, on)} />
            </li>
          ))}
        </List>
      )}
      <Heading>{t("bs.ideas")}</Heading>
      <PresetCards
        botId={bot.id}
        presets={list?.length === 0 ? ["summary", "remind", "watch", "event"] : ["remind", "watch"]}
      />
      <Heading>{t("bs.byItself")}</Heading>
      <List>
        <li>
          <SwitchRow title={t("bs.runsTasks")} sub={t("bs.runsTasksHint")} on={tasks} set={runTasks} />
        </li>
        <li>
          <SwitchRow
            title={t("bs.followUps")}
            sub={t(tasks ? "bs.followUpsHint" : "bs.followUpsOff")}
            on={followUps}
            disabled={!tasks}
            set={(on) => void save({ initiative: on ? "full" : "schedules" })}
          />
        </li>
      </List>
    </Page>
  )
}
