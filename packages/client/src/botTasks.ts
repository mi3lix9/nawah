// Automatic tasks (an `Automation`, specs/bot-platform §3) as Bot settings shows them: a plain sentence whose parts
// can be tapped, the starting points of "New task", and what the Bot's `initiative` lets run.
import type {
  Automation,
  AutomationDraft,
  AutomationTarget,
  AutomationTrigger,
  Bot,
  Initiative,
} from "@nawah/contracts"
import { intlTag, makeT, type Translation } from "@nawah/ui/i18n"
import { durationWords, everyWords, isWeekdays, weekdayShort } from "./agentWords.ts"
import { sameDay } from "./select.ts"

export const taskEn = {
  "task.everyDay": "Every day",
  "task.weekdays": "Weekdays",
  "task.at": "{days} at {time}",
  "task.once": "Once, {when}",
  "task.today": "today at {time}",
  "task.tomorrow": "tomorrow at {time}",
  "task.yesterday": "yesterday at {time}",
  "task.onDay": "{day} at {time}",
  "task.joined": "When someone joins {place}",
  "task.message": "On a new message in {place}",
  "task.closed": "When a Thread closes in {place}",
  "task.tag": "When a tag is added in {place}",
  "task.tagNamed": "When #{tag} is added in {place}",
  "task.noReply": "When nobody replies for {time} in {place}",
  "task.aGroup": "a Group",
  "task.webhook": "When another app calls its link",
  "task.connection": "When a message comes from outside",
  "task.connectionNamed": "When a message comes through {name}",
  "task.do.post": "{when}, {bot} does this: {what} and posts in {where}.",
  "task.do.quiet": "{when}, {bot} does this: {what} and {where}.",
  "task.check.post": "{when}, {bot} checks: {what} and tells you in {where}, only if something needs you.",
  "task.check.quiet": "{when}, {bot} checks: {what} and {where}.",
  "task.new.post": "{when}, {bot} does this: {what} and posts in {where}, only if there is something new.",
  "task.what": "“{what}”",
  "task.whatEmpty": "what you write below",
  "task.where.bot-chat": "the Bot's chat",
  "task.where.in-place": "that same Thread",
  "task.where.quiet": "doesn't post",
  "task.where.room": "a Room",
  "task.line": "{when}, in {where}",
  "task.lineQuiet": "{when}, without posting",
  "task.summaryPrompt": "Summarise what changed since yesterday in three points.",
  "task.untitled": "Task",
} as const

export const taskAr: Translation<typeof taskEn> = {
  "task.everyDay": "كل يوم",
  "task.weekdays": "أيام العمل",
  "task.at": "{days} الساعة {time}",
  "task.once": "مرة واحدة، {when}",
  "task.today": "اليوم {time}",
  "task.tomorrow": "غدًا {time}",
  "task.yesterday": "أمس {time}",
  "task.onDay": "{day} {time}",
  "task.joined": "عند انضمام أحد إلى {place}",
  "task.message": "عند رسالة جديدة في {place}",
  "task.closed": "عند إغلاق سلسلة في {place}",
  "task.tag": "عند إضافة وسم في {place}",
  "task.tagNamed": "عند إضافة ‎#{tag} في {place}",
  "task.noReply": "عند مرور {time} بلا رد في {place}",
  "task.aGroup": "مجموعة",
  "task.webhook": "عندما يستدعي تطبيق آخر رابطها",
  "task.connection": "عند وصول رسالة من الخارج",
  "task.connectionNamed": "عند وصول رسالة عبر {name}",
  "task.do.post": "{when}، ينفّذ {bot}: {what} ويرسله في {where}.",
  "task.do.quiet": "{when}، ينفّذ {bot}: {what} و{where}.",
  "task.check.post": "{when}، يتفقّد {bot}: {what} ويخبرك في {where}، فقط إن احتاج الأمر إليك.",
  "task.check.quiet": "{when}، يتفقّد {bot}: {what} و{where}.",
  "task.new.post": "{when}، ينفّذ {bot}: {what} ويرسله في {where}، فقط إن كان هناك جديد.",
  "task.what": "«{what}»",
  "task.whatEmpty": "ما تكتبه أدناه",
  "task.where.bot-chat": "محادثة البوت",
  "task.where.in-place": "السلسلة نفسها",
  "task.where.quiet": "لا يرسل شيئًا",
  "task.where.room": "غرفة",
  "task.line": "{when}، في {where}",
  "task.lineQuiet": "{when}، دون أن يرسل شيئًا",
  "task.summaryPrompt": "لخّص ما تغيّر منذ الأمس في ثلاث نقاط.",
  "task.untitled": "مهمة",
}

const tTask = makeT(taskEn, taskAr)

/** What a task's ids are called; null when the screen doesn't know (yet). */
export interface TaskNames {
  /** "Design", or "#general" when it watches one Room. */
  readonly place: (groupId: string, roomId: string | null) => string | null
  readonly room: (conversationId: string) => string | null
  readonly connection: (connectionId: string) => string | null
}
export const NO_NAMES: TaskNames = { place: () => null, room: () => null, connection: () => null }

/** "9:00 AM", in the app's clock. */
const timeWords = (at: number) => new Date(at).toLocaleTimeString(intlTag(), { hour: "numeric", minute: "2-digit" })

/** "today at 9:00 AM", "yesterday at …", "Thu 24 Dec at …": before now or after it, in the app's clock. */
export const taskMoment = (at: number, now: number = Date.now()): string => {
  const time = timeWords(at)
  if (sameDay(at, now)) return tTask("task.today", { time })
  const d = new Date(now)
  const day = (by: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + by).getTime()
  if (sameDay(at, day(1))) return tTask("task.tomorrow", { time })
  if (sameDay(at, day(-1))) return tTask("task.yesterday", { time })
  const words = new Date(at).toLocaleDateString(intlTag(), { weekday: "short", month: "short", day: "numeric" })
  return tTask("task.onDay", { day: words, time })
}

/** "9:00 AM" from "09:00". */
const clock = (hhmm: string) =>
  timeWords(new Date(2000, 0, 1, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3, 5))).getTime())

const daysOf = (days: ReadonlyArray<number>) =>
  days.length === 7
    ? tTask("task.everyDay")
    : isWeekdays(days)
      ? tTask("task.weekdays")
      : [...days].sort().map(weekdayShort).join(" ")

/** When a task runs, in full: "Weekdays at 9:00 AM", "When someone joins Design". */
export const taskWhen = (when: AutomationTrigger, names: TaskNames = NO_NAMES, now: number = Date.now()): string => {
  switch (when._tag) {
    case "weekly":
      return tTask("task.at", { days: daysOf(when.days), time: clock(when.time) })
    case "once":
      return tTask("task.once", { when: taskMoment(when.at, now) })
    case "interval":
    case "check-in":
      return everyWords(when.minutes)
    case "event": {
      const place = names.place(when.groupId, when.roomId) ?? tTask("task.aGroup")
      switch (when.event) {
        case "member-joined":
          return tTask("task.joined", { place })
        case "new-message":
          return tTask("task.message", { place })
        case "thread-closed":
          return tTask("task.closed", { place })
        case "tag-added":
          return when.tag ? tTask("task.tagNamed", { place, tag: when.tag }) : tTask("task.tag", { place })
        case "no-reply":
          return tTask("task.noReply", { place, time: durationWords(when.idleMinutes ?? 60) })
      }
      return ""
    }
    case "webhook":
      return tTask("task.webhook")
    case "connection": {
      const name = names.connection(when.connectionId)
      return name ? tTask("task.connectionNamed", { name }) : tTask("task.connection")
    }
  }
}

const whereOf = (target: AutomationTarget, names: TaskNames) =>
  target._tag === "conversation"
    ? (names.room(target.conversationId) ?? tTask("task.where.room"))
    : tTask(`task.where.${target._tag}`)

/** A piece of the sentence; a piece with a `field` is a button to that field of the editor. */
export interface SentencePart {
  readonly text: string
  readonly field?: "when" | "time" | "what" | "where"
}

/** Splits "{a} and {b}" into its words and what fills its holes. */
const parts = (
  sentence: string,
  holes: Readonly<Record<string, SentencePart | ReadonlyArray<SentencePart>>>,
): ReadonlyArray<SentencePart> =>
  sentence
    .split(/(\{\w+\})/)
    .filter((s) => s !== "")
    .flatMap((s) => {
      const hole = /^\{(\w+)\}$/.exec(s)?.[1]
      return hole !== undefined && hole in holes ? holes[hole]! : { text: s }
    })

const PROMPT_SHOWN = 90
const shorten = (s: string, max: number) => {
  if (s.length <= max) return s
  let out = ""
  for (const c of s) {
    if (out.length + c.length > max - 1) break
    out += c
  }
  const space = out.lastIndexOf(" ")
  return `${(space > max / 2 ? out.slice(0, space) : out).trimEnd()}…`
}

/** The task in one sentence, as pieces: "Weekdays at 9:00, Atlas does this: “…” and posts in the Bot's chat." */
export const taskSentence = (
  d: Pick<AutomationDraft, "when" | "prompt" | "target" | "skipIfNothingNew">,
  bot: string,
  names: TaskNames = NO_NAMES,
  now: number = Date.now(),
): ReadonlyArray<SentencePart> => {
  const quiet = d.target._tag === "quiet"
  const kind = d.when._tag === "check-in" ? "check" : d.skipIfNothingNew && !quiet ? "new" : "do"
  const sentence = tTask(kind === "new" ? "task.new.post" : quiet ? `task.${kind}.quiet` : `task.${kind}.post`)
  const words = d.prompt
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.。]$/, "")
  const when: ReadonlyArray<SentencePart> =
    d.when._tag === "weekly" && d.when.days.length > 0
      ? parts(tTask("task.at"), {
          days: { text: daysOf(d.when.days), field: "when" },
          time: { text: clock(d.when.time), field: "time" },
        })
      : [{ text: d.when._tag === "weekly" ? "…" : taskWhen(d.when, names, now), field: "when" }]
  return parts(sentence, {
    when,
    bot: { text: bot },
    what: {
      text: words ? tTask("task.what", { what: shorten(words, PROMPT_SHOWN) }) : tTask("task.whatEmpty"),
      field: "what",
    },
    where: { text: whereOf(d.target, names), field: "where" },
  })
}

/** A task's line in a list: "Weekdays at 9:00 AM, in the Bot's chat". */
export const taskLine = (
  a: Pick<Automation, "when" | "target">,
  names: TaskNames = NO_NAMES,
  now: number = Date.now(),
): string => {
  const when = taskWhen(a.when, names, now)
  return a.target._tag === "quiet"
    ? tTask("task.lineQuiet", { when })
    : tTask("task.line", { when, where: whereOf(a.target, names) })
}

const MAX_NAME = 60

/** A name made from what the task does, for one left without a name: its first line, short enough to be a name. */
export const taskName = (prompt: string): string => {
  const line = prompt
    .split("\n")
    .map((l) =>
      l
        .replace(/^[\s#>*+-]+/, "")
        .replace(/[*_`]/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .find((l) => l !== "")
  if (!line) return tTask("task.untitled")
  const sentence = /^(.{3,}?)[.!?؟:](?:\s|$)/.exec(line)?.[1] ?? line
  return shorten(sentence, MAX_NAME)
}

// ---- Starting points ---------------------------------------------------------------------------------------

export const TASK_PRESETS = ["summary", "remind", "watch", "event", "app", "blank"] as const
export type TaskPreset = (typeof TASK_PRESETS)[number]

/** Sunday to Thursday. */
export const TASK_WORK_WEEK = [0, 1, 2, 3, 4]
const HOUR = 3_600_000

export interface TaskContext {
  readonly now: number
  readonly timeZone: string
  /** The first Group the Bot is in, and the first Connection there. */
  readonly groupId: string | null
  readonly connectionId: string | null
  /** Where the Bot's tasks post unless told otherwise (`defaultAutomationTarget`); left out: its Bot Chat. */
  readonly target?: AutomationTarget
}

/** The trigger a kind starts from. */
export const triggerOf = (kind: AutomationTrigger["_tag"], c: TaskContext): AutomationTrigger => {
  switch (kind) {
    case "weekly":
      return { _tag: "weekly", days: TASK_WORK_WEEK, time: "09:00" }
    case "once":
      return { _tag: "once", at: (Math.ceil(c.now / HOUR) * HOUR + HOUR) as never }
    case "interval":
      return { _tag: "interval", minutes: 60 }
    case "check-in":
      return { _tag: "check-in", minutes: 60 }
    case "event":
      return { _tag: "event", event: "member-joined", groupId: (c.groupId ?? "") as never, roomId: null }
    case "webhook":
      return { _tag: "webhook" }
    case "connection":
      return { _tag: "connection", connectionId: (c.connectionId ?? "") as never }
  }
}

/** A draft moved to another kind of trigger, keeping its words and what still fits. */
export const withKind = (d: AutomationDraft, kind: AutomationTrigger["_tag"], c: TaskContext): AutomationDraft => ({
  ...d,
  when: triggerOf(kind, c),
  // An outside message is answered where it came in; only these two have a place of their own.
  target:
    kind === "connection"
      ? { _tag: "in-place" }
      : d.target._tag === "in-place" && kind !== "event"
        ? (c.target ?? { _tag: "bot-chat" })
        : d.target,
  // A check-in stays quiet unless something needs you, and always starts fresh.
  ...(kind === "check-in" ? { thread: "fresh" as const, skipIfNothingNew: true } : {}),
})

const PRESET_KIND = {
  summary: "weekly",
  remind: "once",
  watch: "check-in",
  event: "event",
  blank: "weekly",
} as const satisfies Partial<Record<TaskPreset, AutomationTrigger["_tag"]>>

/** What "New task" opens the editor with. */
export const presetDraft = (preset: TaskPreset, c: TaskContext): AutomationDraft =>
  withKind(
    {
      name: "",
      enabled: true,
      when: triggerOf("weekly", c),
      prompt: preset === "summary" ? tTask("task.summaryPrompt") : "",
      target: c.target ?? { _tag: "bot-chat" },
      activeHours: null,
      timeZone: c.timeZone,
      thread: "continue",
      skipIfNothingNew: false,
    },
    preset === "app" ? (c.connectionId ? "connection" : "webhook") : PRESET_KIND[preset],
    c,
  )

/** Whether the server would take it: every part it needs is there. The name may be empty (`taskName` makes one). */
export const taskReady = (d: AutomationDraft): boolean =>
  d.prompt.trim() !== "" &&
  (d.when._tag !== "weekly" || d.when.days.length > 0) &&
  (d.when._tag !== "event" || d.when.groupId !== "") &&
  (d.when._tag !== "connection" || d.when.connectionId !== "") &&
  (d.target._tag !== "conversation" || d.target.conversationId !== "") &&
  (d.target._tag !== "in-place" || d.when._tag === "event" || d.when._tag === "connection")

// ---- What the Bot's initiative lets run ----------------------------------------------------------------------

/**
 * Why a task that is on would still be skipped, like the server's `skipReason` (apps/server/src/automations/schedule.ts):
 * "paused" the Bot is; "off" no task runs; "full" a check-in, or a task the Bot made itself, needs initiative `full`.
 */
export type TaskBlock = "paused" | "off" | "full"
export const taskBlock = (
  bot: Pick<Bot, "paused" | "initiative">,
  task: { readonly kind: AutomationTrigger["_tag"]; readonly createdBy: Automation["createdBy"] },
): TaskBlock | null =>
  bot.paused
    ? "paused"
    : bot.initiative === "off"
      ? "off"
      : bot.initiative === "schedules" && (task.kind === "check-in" || task.createdBy === "bot")
        ? "full"
        : null

/** The least initiative that lets a task of this kind run, from the one the Bot has (never less than it). */
export const initiativeFor = (has: Initiative, kind: AutomationTrigger["_tag"]): Initiative =>
  has === "full" || kind === "check-in" ? "full" : "schedules"

/** The two switches the three levels are shown as: tasks run at all, and the Bot adds its own follow-ups. */
export const initiativeSwitches = (i: Initiative) => ({ tasks: i !== "off", followUps: i === "full" })

/** The level after "tasks run" is switched: on again brings back the level it had before. */
export const withTasksOn = (on: boolean, before: Initiative | null): Initiative =>
  !on ? "off" : before === "full" ? "full" : "schedules"
