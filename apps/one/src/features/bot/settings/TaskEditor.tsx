// A task's editor (an `Automation`, specs/bot-platform §3): the task as one sentence whose parts lead to their field,
// then When, What and Where, with the rest under More options. Inside Bot settings, and as a sheet of its own from
// Group settings. A new task is saved by Start; Try it now saves it switched off first, since only a saved one runs.
import {
  connectionsOn,
  defaultAutomationTarget,
  initiativeFor,
  isWeekdays,
  nextAutomationAt,
  presetDraft,
  reasonWords,
  runSummaryWords,
  taskBlock,
  taskMoment,
  taskName,
  type TaskPreset,
  taskReady,
  taskSentence,
  TASK_WORK_WEEK,
  upsertAutomation,
  withKind,
} from "@nawah/client"
import {
  type Automation,
  type AutomationDraft,
  type AutomationTarget,
  type AutomationTrigger,
  type Bot,
  type GroupEventKind,
  MAX_PROMPT_LENGTH,
} from "@nawah/contracts"
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { onForgetAccount } from "../../../session/account.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { AlertDialog, Button, cn, Icon, Input, Select, Textarea, useToast } from "../../../ui/index.ts"
import { deviceZone, draftOf, loadRuns, saveAutomation, useLoad } from "../../agents/data.ts"
import { OUTCOME_CLASS, outcomeWords, useBotPlaces } from "../../agents/parts.tsx"
import { CommandBox } from "../../group/sheets.tsx"
import { DateTimeField, DayChips, localDate, TimeSelect } from "../../statusRules/fields.tsx"
import { Chips, List, More, NoRows, Note, Page, SmallButton, SwitchRow } from "./parts.tsx"
import { trackSave, useSaveBot } from "./save.ts"

type Kind = AutomationTrigger["_tag"]
/** What a task waits for, in five; "schedule" and "app" hold two triggers each. */
const FAMILIES = {
  schedule: "weekly",
  once: "once",
  watch: "check-in",
  event: "event",
  app: "webhook",
} as const satisfies Record<string, Kind>
type Family = keyof typeof FAMILIES
const familyOf = (kind: Kind): Family =>
  kind === "weekly" || kind === "interval"
    ? "schedule"
    : kind === "check-in"
      ? "watch"
      : kind === "webhook" || kind === "connection"
        ? "app"
        : kind

const EVENTS: ReadonlyArray<GroupEventKind> = ["member-joined", "new-message", "thread-closed", "tag-added", "no-reply"]
const EVERY = [15, 30, 60, 120, 240, 480, 1440]
const IDLE = [30, 60, 120, 240, 1440]
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]

const pad = (n: number) => String(n).padStart(2, "0")
const localStamp = (at: number) => {
  const d = new Date(at)
  return `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const parseStamp = (s: string) =>
  new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16)).getTime()

const minutesLabel = (m: number) =>
  m % 1440 === 0
    ? t("ag.daysN", { count: m / 1440 })
    : m % 60 === 0
      ? t("ag.hoursN", { count: m / 60 })
      : t("ag.mins", { count: m })

/** The usual lengths, and the one it has when that is another (a task the Bot made). */
const minuteOptions = (usual: ReadonlyArray<number>, has: number) =>
  [...new Set([...usual, has])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: minutesLabel(m) }))

/** One step: its name beside its fields (over them on a phone). */
const Step = ({
  title,
  first,
  box,
  children,
}: {
  title: string
  first?: boolean
  box?: Ref<HTMLElement>
  children: ReactNode
}) => (
  <section
    ref={box}
    aria-label={title}
    className={cn(
      "grid grid-cols-[56px_1fr] gap-x-3 gap-y-1.5 py-3.5 max-md:grid-cols-1",
      !first && "border-t border-[var(--rule)]",
    )}
  >
    <h4 className="pt-1.5 text-sm font-semibold text-[var(--ink-2)] max-md:pt-0">{title}</h4>
    <div className="flex min-w-0 flex-col gap-3">{children}</div>
  </section>
)

const hint = "text-[12.5px] text-[var(--muted)]"

/**
 * Unfinished tasks, until they are started, saved, cancelled or deleted: another section, Back or closing the pop-up
 * leaves the editor, and what was typed is there again when it is opened.
 */
const unfinished = new Map<string, { draft: AutomationDraft; savedId: string | null; from: string | null }>()
onForgetAccount(() => unfinished.clear())
/** A saved task's text to compare, without its switch: the list turns that on and off. */
const snapshot = (a: Automation | undefined) => (a ? JSON.stringify({ ...draftOf(a), enabled: true }) : null)

export const TaskEditor = ({
  bot,
  id,
  preset = "blank",
  titleRef,
  done: leave,
}: {
  bot: Bot
  id: string | null
  preset?: TaskPreset
  titleRef?: Ref<HTMLHeadingElement>
  /** Leaves the editor: started, saved, cancelled or deleted. */
  done: () => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const saveBot = useSaveBot(bot)
  const { rooms, groups, connections, names } = useBotPlaces(bot.id)
  // The first Group and Connection fill in when they arrive after the editor opened.
  const own = defaultAutomationTarget(store, bot)
  const context = {
    now: Date.now(),
    // Its Group may still be loading: no room yet, and the task can't start without one.
    target: own ?? { _tag: "conversation" as const, conversationId: "" as never },
    timeZone: deviceZone(),
    groupId: groups[0]?.id ?? null,
    connectionId: connections[0]?.id ?? null,
  }
  const draftKey = `${bot.id}:${id ?? `new-${preset}`}`
  const tasks = [...(store.automations[bot.id] ?? []), ...Object.values(store.groupAutomations).flat()]
  // Not when the task was changed elsewhere since (or deleted): the newer one shows.
  const [kept, setKept] = useState(() => {
    const u = unfinished.get(draftKey)
    return u && u.from === snapshot(tasks.find((a) => a.id === u.savedId)) ? u : null
  })
  const [savedId, setSavedId] = useState(kept?.savedId ?? id)
  const saved = savedId ? tasks.find((a) => a.id === savedId) : undefined
  const fresh = () => (saved ? draftOf(saved) : presetDraft(preset, context))
  const [draft, setDraft] = useState<AutomationDraft>(() =>
    kept ? { ...kept.draft, enabled: saved?.enabled ?? kept.draft.enabled } : fresh(),
  )
  const opened = useRef(draft)
  useEffect(() => {
    if (draft !== opened.current) unfinished.set(draftKey, { draft, savedId, from: snapshot(saved) })
    // Only what is typed counts, not the task changing underneath.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft])
  const done = () => {
    unfinished.delete(draftKey)
    leave()
  }
  const [choosingDays, setChoosingDays] = useState(false)
  const [sample, setSample] = useState("")
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const whenRef = useRef<HTMLDivElement | null>(null)
  const timeRef = useRef<HTMLDivElement | null>(null)
  const whatRef = useRef<HTMLTextAreaElement | null>(null)
  const whereRef = useRef<HTMLElement | null>(null)

  const w0 = draft.when
  const w: AutomationTrigger =
    w0._tag === "event" && w0.groupId === "" && context.groupId
      ? { ...w0, groupId: context.groupId as never }
      : w0._tag === "connection" && w0.connectionId === "" && context.connectionId
        ? { ...w0, connectionId: context.connectionId as never }
        : w0
  const noRoom = draft.target._tag === "conversation" && draft.target.conversationId === ""
  const d: AutomationDraft = { ...draft, when: w, ...(noRoom && own ? { target: own } : {}) }
  const set = (patch: Partial<AutomationDraft>) => setDraft((x) => ({ ...x, ...patch }))
  const ready = taskReady(d) && !busy
  const isNew = id === null

  /** To the field a part of the sentence stands for: its picked choice, or its first control. */
  const go = (field: "when" | "time" | "what" | "where") => {
    if (field === "what") return whatRef.current?.focus?.()
    const box = (field === "when" ? whenRef : field === "time" ? timeRef : whereRef).current
    const control = (box?.querySelector?.('[role="radio"][tabindex="0"]') ?? box?.querySelector?.("button, input")) as {
      focus?: () => void
    } | null
    control?.focus?.()
  }

  const keep = (enabled: boolean): Promise<Automation | null> =>
    trackSave(
      bot.id,
      saveAutomation(session, bot.id, savedId, {
        ...d,
        enabled,
        name: d.name.trim() || taskName(d.prompt),
        prompt: d.prompt.trim(),
      }),
    ).then(
      (a) => {
        // From here it is that task: pressing again saves it, never a second one.
        setSavedId(a.id)
        unfinished.delete(draftKey)
        setKept(null)
        return a
      },
      (e: Error) => {
        toast(e.message)
        return null
      },
    )
  /** One press at a time, to its very end. */
  const pressed = (run: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    void run().finally(() => setBusy(false))
  }

  // What the Bot's settings would still stop this task for; a task the Bot made itself needs the same as a check-in.
  const createdBy = saved?.createdBy ?? "owner"
  const enabled = isNew || d.enabled
  const block = enabled ? taskBlock(bot, { kind: w._tag, createdBy }) : null
  const needs = createdBy === "bot" ? "full" : initiativeFor(bot.initiative, w._tag)
  const allow = () => saveBot({ initiative: needs })

  const start = async () => {
    const a = await keep(true)
    if (!a) return
    // Saved but not allowed to run: allow it, as the button said it would.
    if ((block === "off" || block === "full") && !(await allow())) return
    // Its link is made now, and the other app needs it: stay on the task.
    if (a.when._tag === "webhook")
      openSheet({ _tag: "BotSettings", botId: bot.id, tab: "tasks", task: { _tag: "edit", id: a.id } })
    else done()
  }
  const tryNow = async () => {
    const a = await keep(isNew ? false : d.enabled)
    if (!a) return
    await session.call("automations.runNow", { id: a.id, ...(sample.trim() ? { sample: sample.trim() } : {}) }).then(
      () => toast(t(isNew ? "bs.tryStartedOff" : "bs.tryStarted")),
      (e: Error) => toast(e.message),
    )
  }
  const remove = () =>
    savedId &&
    trackSave(bot.id, session.call("automations.delete", { id: savedId as never })).then(done, (e: Error) =>
      toast(e.message),
    )

  const next = nextAutomationAt(w, Date.now(), d.timeZone, saved?.lastRunAt ?? null)
  const family = familyOf(w._tag)
  const repeat =
    w._tag === "interval"
      ? "often"
      : w._tag === "weekly" && !choosingDays && w.days.length === 7
        ? "daily"
        : w._tag === "weekly" && !choosingDays && isWeekdays(w.days)
          ? "weekdays"
          : "chosen"
  const pickRepeat = (r: "daily" | "weekdays" | "chosen" | "often") => {
    setChoosingDays(r === "chosen")
    if (r === "often") return w._tag !== "interval" && setDraft(withKind(d, "interval", context))
    const weekly = w._tag === "weekly" ? w : { _tag: "weekly" as const, days: TASK_WORK_WEEK, time: "09:00" }
    set({ when: r === "chosen" ? weekly : { ...weekly, days: r === "daily" ? EVERY_DAY : TASK_WORK_WEEK } })
  }

  return (
    <Page
      footer={
        <>
          <Button
            variant="primary"
            className="max-md:h-11"
            disabled={!ready}
            onClick={() => pressed(isNew ? start : () => keep(d.enabled).then((a) => a && done()))}
          >
            {isNew ? t(block === "off" || block === "full" ? "bs.allowStart" : "bs.start") : t("common.save")}
          </Button>
          <Button variant="secondary" className="max-md:h-11" disabled={!ready} onClick={() => pressed(tryNow)}>
            {t(isNew ? "bs.try" : "ag.runNow")}
          </Button>
          <Button variant="ghost" className="ms-auto max-md:h-11" onClick={done}>
            {t("common.cancel")}
          </Button>
        </>
      }
    >
      <div className="mb-2.5 flex min-h-11 items-center gap-3">
        <h3
          ref={titleRef}
          tabIndex={-1}
          dir="auto"
          className="min-w-0 flex-1 text-[17px] leading-snug font-semibold outline-none"
        >
          {isNew ? t(`bs.preset.${preset}`) : (saved?.name ?? t("bs.taskGone"))}
        </h3>
      </div>
      {kept ? (
        <div className="mb-3">
          <Note
            action={
              <SmallButton
                onClick={() => {
                  unfinished.delete(draftKey)
                  const back = fresh()
                  opened.current = back
                  setDraft(back)
                  setKept(null)
                }}
              >
                {t("bs.discard")}
              </SmallButton>
            }
          >
            {t("bs.taskKept")}
          </Note>
        </div>
      ) : null}
      <p className="mb-1 rounded-xl bg-[var(--surface-2)] p-3.5 text-[15px] leading-loose">
        {taskSentence(d, iso(bot.displayName), names).map((p, i) =>
          p.field ? (
            // Not a <button>: those don't wrap with the sentence.
            <span
              key={i}
              role="button"
              tabIndex={0}
              dir="auto"
              className="cursor-pointer rounded-sm border-b-[1.5px] border-dashed border-[var(--accent)] text-[var(--accent)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              onClick={() => p.field && go(p.field)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return
                e.preventDefault()
                if (p.field) go(p.field)
              }}
            >
              {p.text}
            </span>
          ) : (
            <span key={i}>{p.text}</span>
          ),
        )}
      </p>
      {block ? (
        <div className="mt-2">
          <Note
            action={
              !isNew ? (
                <SmallButton onClick={() => void (block === "paused" ? saveBot({ paused: false }) : allow())}>
                  {t("bs.turnOn")}
                </SmallButton>
              ) : undefined
            }
          >
            {block === "paused"
              ? t("bs.tasksPaused", { name: iso(bot.displayName) })
              : needs === "full"
                ? t(isNew ? "bs.needsFullNew" : "bs.needsFull")
                : t(isNew ? "bs.needsOnNew" : "bs.tasksOff")}
          </Note>
        </div>
      ) : null}
      {!isNew ? (
        <div className="mt-3">
          <List>
            <li>
              <SwitchRow title={t("bs.taskOn")} on={d.enabled} set={(on) => set({ enabled: on })} />
            </li>
          </List>
        </div>
      ) : null}

      <Step title={t("ag.when")} first>
        <Chips
          label={t("bs.family")}
          value={family}
          options={(Object.keys(FAMILIES) as Array<Family>).map((f) => [f, t(`bs.family.${f}`)] as const)}
          pick={(f) => f !== family && setDraft(withKind(d, FAMILIES[f], context))}
        />
        <div ref={whenRef} className="flex flex-col gap-3">
          {w._tag === "weekly" || w._tag === "interval" ? (
            <>
              <Chips
                label={t("ag.days")}
                value={repeat}
                options={(["daily", "weekdays", "chosen", "often"] as const).map(
                  (r) => [r, t(`bs.repeat.${r}`)] as const,
                )}
                pick={pickRepeat}
              />
              {w._tag === "weekly" ? (
                <>
                  {repeat === "chosen" ? (
                    <DayChips
                      label={t("ag.days")}
                      days={w.days}
                      order={TASK_WORK_WEEK}
                      onChange={(days) => {
                        setChoosingDays(true)
                        set({ when: { ...w, days } })
                      }}
                    />
                  ) : null}
                  <div ref={timeRef} className="w-48">
                    <TimeSelect label={t("ag.time")} value={w.time} onPick={(time) => set({ when: { ...w, time } })} />
                  </div>
                </>
              ) : null}
            </>
          ) : null}
          {w._tag === "interval" || w._tag === "check-in" ? (
            <div className="w-48">
              <Select
                label={t("ag.every")}
                value={String(w.minutes)}
                options={minuteOptions(EVERY, w.minutes)}
                onPick={(v) => set({ when: { ...w, minutes: Number(v) } })}
              />
            </div>
          ) : null}
          {w._tag === "check-in" ? <p className={hint}>{t("ag.checkInHint")}</p> : null}
          {w._tag === "once" ? (
            <DateTimeField
              label={t("ag.at")}
              value={localStamp(w.at)}
              onChange={(v) => set({ when: { _tag: "once", at: parseStamp(v) as never } })}
            />
          ) : null}
          {w._tag === "event" ? (
            groups.length === 0 ? (
              <p className={hint}>{t("ag.noGroups")}</p>
            ) : (
              <>
                <Select
                  label={t("ag.event")}
                  value={w.event}
                  options={EVENTS.map((e) => ({ value: e, label: t(`ag.event.${e}`) }))}
                  onPick={(v) => set({ when: { ...w, event: v as GroupEventKind } })}
                />
                <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
                  <Select
                    label={t("ag.group")}
                    value={w.groupId}
                    options={groups.map((g) => ({ value: g.id, label: g.name }))}
                    onPick={(v) => set({ when: { ...w, groupId: v as never, roomId: null } })}
                  />
                  <Select
                    label={t("ag.room")}
                    value={w.roomId ?? "any"}
                    options={[
                      { value: "any", label: t("ag.anyRoom") },
                      ...rooms
                        .filter((r) => r.groupId === w.groupId)
                        .map((r) => ({ value: r.roomId, label: `#${r.name}` })),
                    ]}
                    onPick={(v) => set({ when: { ...w, roomId: (v === "any" ? null : v) as never } })}
                  />
                </div>
                {w.event === "tag-added" ? (
                  <label className="flex flex-col gap-1.5 text-sm font-medium">
                    {t("ag.tag")}
                    <Input
                      dir="auto"
                      maxLength={40}
                      value={w.tag ?? ""}
                      onChange={(e) => {
                        const tag = e.currentTarget.value.replace(/^#/, "")
                        const { tag: _old, ...rest } = w
                        set({ when: tag ? { ...rest, tag } : rest })
                      }}
                    />
                  </label>
                ) : null}
                {w.event === "no-reply" ? (
                  <Select
                    label={t("ag.idle")}
                    value={String(w.idleMinutes ?? 60)}
                    options={minuteOptions(IDLE, w.idleMinutes ?? 60)}
                    onPick={(v) => set({ when: { ...w, idleMinutes: Number(v) } })}
                  />
                ) : null}
              </>
            )
          ) : null}
          {w._tag === "connection" || (w._tag === "webhook" && connectionsOn(store)) ? (
            <Chips
              label={t("bs.family.app")}
              value={w._tag}
              options={[
                ["webhook", t("bs.app.webhook")],
                ["connection", t("bs.app.connection")],
              ]}
              pick={(k) => k !== w._tag && setDraft(withKind(d, k, context))}
            />
          ) : null}
          {w._tag === "webhook" ? <WebhookUrl automation={saved?.when._tag === "webhook" ? saved : undefined} /> : null}
          {w._tag === "connection" ? (
            connections.length === 0 ? (
              <p className={hint}>{t("ag.noConnections")}</p>
            ) : (
              <Select
                label={t("ag.connection")}
                value={w.connectionId}
                options={connections.map((c) => ({
                  value: c.id,
                  label: `${c.name} → #${rooms.find((r) => r.roomId === c.roomId)?.name ?? "?"}`,
                }))}
                onPick={(v) => set({ when: { _tag: "connection", connectionId: v as never } })}
              />
            )
          ) : null}
        </div>
        {next !== null && enabled && block === null ? (
          <p className={hint}>{t("ag.nextRun", { when: taskMoment(next) })}</p>
        ) : w._tag === "once" && next === null ? (
          <p className="text-[12.5px] text-[var(--warn)]">{t("bs.oncePassed")}</p>
        ) : null}
      </Step>

      <Step title={t("bs.what")}>
        <Textarea
          ref={whatRef}
          dir="auto"
          rows={3}
          maxLength={MAX_PROMPT_LENGTH}
          value={d.prompt}
          aria-label={t("ag.botDoes")}
          placeholder={t(`bs.whatPlaceholder.${family}`)}
          onChange={(e) => set({ prompt: e.currentTarget.value })}
        />
      </Step>

      <Step title={t("ag.where")} box={whereRef}>
        <Chips
          label={t("ag.where")}
          value={d.target._tag}
          options={(
            [
              // A Bot of one Group has no chat of its own.
              ...(bot.kind === "group" ? [] : (["bot-chat"] as const)),
              "conversation",
              ...(w._tag === "event" || w._tag === "connection" ? (["in-place"] as const) : []),
              "quiet",
            ] as const
          ).map((k) => [k, t(`ag.target.${k}`)] as const)}
          pick={(k) =>
            k !== d.target._tag &&
            set({
              target:
                k === "conversation"
                  ? { _tag: "conversation", conversationId: (rooms[0]?.conversationId ?? "") as never }
                  : ({ _tag: k } as AutomationTarget),
            })
          }
        />
        {d.target._tag === "conversation" ? (
          rooms.length === 0 ? (
            <p className={hint}>{t("ag.noRooms")}</p>
          ) : (
            <>
              <Select
                label={t("ag.room")}
                value={d.target.conversationId}
                options={rooms.map((r) => ({ value: r.conversationId, label: `${r.groupName} › #${r.name}` }))}
                onPick={(v) => set({ target: { _tag: "conversation", conversationId: v as never } })}
              />
              <p className={hint}>{t("ag.roomGate")}</p>
            </>
          )
        ) : null}
      </Step>

      <More title={t("bs.more")}>
        <List>
          <li>
            <SwitchRow
              title={t("ag.skip")}
              // A check-in is always quiet when nothing needs you, and always starts fresh (the server's rule).
              sub={t(w._tag === "check-in" ? "bs.watchAlways" : "ag.skipHint")}
              on={w._tag === "check-in" || d.skipIfNothingNew}
              disabled={w._tag === "check-in"}
              set={(skipIfNothingNew) => set({ skipIfNothingNew })}
            />
          </li>
          <li>
            <SwitchRow
              title={t("ag.activeHours")}
              sub={t("ag.activeHoursHint")}
              on={d.activeHours !== null}
              set={(on) => set({ activeHours: on ? { days: TASK_WORK_WEEK, start: "09:00", end: "18:00" } : null })}
            />
            {d.activeHours ? (
              <div className="flex flex-col gap-3 px-3.5 pb-3.5">
                <DayChips
                  label={t("ag.days")}
                  days={d.activeHours.days}
                  order={TASK_WORK_WEEK}
                  onChange={(days) => days.length > 0 && set({ activeHours: { ...d.activeHours!, days } })}
                />
                <div className="grid grid-cols-2 gap-3">
                  <TimeSelect
                    label={t("ag.from")}
                    value={d.activeHours.start}
                    onPick={(from) => set({ activeHours: { ...d.activeHours!, start: from } })}
                  />
                  <TimeSelect
                    label={t("ag.to")}
                    value={d.activeHours.end}
                    onPick={(end) => set({ activeHours: { ...d.activeHours!, end } })}
                  />
                </div>
              </div>
            ) : null}
          </li>
          <li>
            <SwitchRow
              title={t("bs.fresh")}
              sub={t(w._tag === "check-in" ? "bs.watchAlways" : "bs.freshHint")}
              on={w._tag === "check-in" || d.thread === "fresh"}
              disabled={w._tag === "check-in"}
              set={(on) => set({ thread: on ? "fresh" : "continue" })}
            />
          </li>
        </List>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          {t("ag.name")}
          <Input
            dir="auto"
            maxLength={60}
            className="font-normal max-md:h-11"
            value={d.name}
            placeholder={d.prompt.trim() ? taskName(d.prompt) : t("bs.nameAuto")}
            onChange={(e) => set({ name: e.currentTarget.value })}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          {t("bs.sample")}
          <Textarea
            dir="auto"
            rows={2}
            maxLength={4000}
            className="font-normal"
            value={sample}
            placeholder={t("ag.samplePlaceholder")}
            onChange={(e) => setSample(e.currentTarget.value)}
          />
        </label>
      </More>

      {savedId ? (
        <More title={t("bs.history")} open={!isNew}>
          <Runs id={savedId} />
        </More>
      ) : null}
      {savedId ? (
        <Button variant="danger" className="mt-3 self-start max-md:h-11" onClick={() => setDeleting(true)}>
          <Icon name="trash" size={15} />
          {t("bs.deleteTask")}
        </Button>
      ) : null}
      <AlertDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t("bs.deleteTaskAsk", { name: iso(saved?.name ?? "") })}
        description={t("bs.deleteTaskSure")}
        confirmLabel={t("bs.deleteTask")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={() => void remove()}
      />
    </Page>
  )
}

/** Its last runs: how each went, and what it said. */
const Runs = ({ id }: { id: string }) => {
  const { store } = useSessionState()
  const load = useLoad(id, loadRuns)
  const runs = store.automationRuns[id]
  if (!runs || runs.length === 0) return <NoRows load={runs ? null : load} empty={t("ag.noRuns")} />
  return (
    <List label={t("bs.history")}>
      {runs.slice(0, 8).map((r) => (
        <li key={r.id} className="flex items-baseline gap-3 px-3.5 py-2 text-[13px]">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]" dir="auto">
            {r.summary ? runSummaryWords(r.summary) : reasonWords(r.reason)}
            <span className="block text-xs text-[var(--muted)]">{taskMoment(r.startedAt)}</span>
          </span>
          <span className={cn("shrink-0 font-medium", OUTCOME_CLASS[r.outcome])}>{outcomeWords(r.outcome)}</span>
        </li>
      ))}
    </List>
  )
}

/** A webhook's secret URL with Copy and New URL; a new task gets one when saved. */
const WebhookUrl = ({ automation: a }: { automation: Automation | undefined }) => {
  const session = useSession()
  const toast = useToast()
  if (!a?.webhookUrl) return <p className={hint}>{t("ag.webhookAfterSave")}</p>
  return (
    <div className="flex flex-col items-start gap-2 [&>div]:mt-0 [&>div]:w-full">
      <CommandBox text={a.webhookUrl} label={t("bs.app.webhook")} />
      <SmallButton
        onClick={() =>
          void trackSave(a.botId, session.call("automations.rotateWebhook", { id: a.id })).then(
            (next) => session.update((s) => upsertAutomation(s, next)),
            (e: Error) => toast(e.message),
          )
        }
      >
        {t("ag.rotate")}
      </SmallButton>
      <p className={hint}>{t("ag.webhookHint")}</p>
    </div>
  )
}
