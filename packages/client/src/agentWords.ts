// How proactive Bots read (specs/bot-platform/SPEC.md): a trigger in a line ("Weekdays 9:00", "Every 30 min",
// "When someone joins"), when it runs next, and the chip on a reply an automation or another Bot started.
// Pure and shared by every screen; the app spreads `agentEn`/`agentAr` into its own `t`.
import {
  type Automation,
  type AutomationTarget,
  type AutomationTrigger,
  localParts,
  safeZone,
  zonedInstant,
} from "@nawah/contracts"
import { intlTag, makeT, type Translation } from "@nawah/ui/i18n"

export const agentEn = {
  "agentWords.daily": "Daily {time}",
  "agentWords.weekdays": "Weekdays {time}",
  "agentWords.weekly": "{days} {time}",
  "agentWords.once": "Once · {when}",
  "agentWords.everyMin": "Every {count} min",
  "agentWords.everyHour": { one: "Every hour", other: "Every {count} h" },
  "agentWords.everyDay": { one: "Every day", other: "Every {count} days" },
  "agentWords.checkIn": "Check-in · {every}",
  "agentWords.memberJoined": "When someone joins",
  "agentWords.newMessage": "On a new message",
  "agentWords.threadClosed": "When a Thread closes",
  "agentWords.tagAdded": "When a tag is added",
  "agentWords.tagAddedNamed": "When #{tag} is added",
  "agentWords.noReply": "No reply for {time}",
  "agentWords.webhook": "Webhook",
  "agentWords.connection": "New outside conversation",
  "agentWords.inMin": { one: "in 1 min", other: "in {count} min" },
  "agentWords.today": "today {time}",
  "agentWords.tomorrow": "tomorrow {time}",
  "agentWords.now": "now",
  "agentWords.chip.scheduled": "Scheduled",
  "agentWords.chip.checkIn": "Check-in",
  "agentWords.chip.followUp": "Follow-up",
  "agentWords.chip.automation": "Automation",
  "agentWords.askedBy": "asked by {name}",
  "agentWords.target.botChat": "Bot chat",
  "agentWords.target.inPlace": "In that Thread",
  "agentWords.target.quiet": "Quietly",
  "agentWords.target.room": "A Room",
  "agentWords.minutes": "{count} min",
  "agentWords.hours": { one: "1 h", other: "{count} h" },
} as const

export const agentAr: Translation<typeof agentEn> = {
  "agentWords.daily": "يوميًا {time}",
  "agentWords.weekdays": "أيام العمل {time}",
  "agentWords.weekly": "{days} {time}",
  "agentWords.once": "مرة واحدة · {when}",
  "agentWords.everyMin": "كل {count} دقيقة",
  "agentWords.everyHour": { one: "كل ساعة", other: "كل {count} ساعات" },
  "agentWords.everyDay": { one: "كل يوم", other: "كل {count} أيام" },
  "agentWords.checkIn": "تفقّد · {every}",
  "agentWords.memberJoined": "عند انضمام أحد",
  "agentWords.newMessage": "عند رسالة جديدة",
  "agentWords.threadClosed": "عند إغلاق سلسلة",
  "agentWords.tagAdded": "عند إضافة وسم",
  "agentWords.tagAddedNamed": "عند إضافة #{tag}",
  "agentWords.noReply": "بلا رد منذ {time}",
  "agentWords.webhook": "Webhook",
  "agentWords.connection": "محادثة خارجية جديدة",
  "agentWords.inMin": { one: "بعد دقيقة", other: "بعد {count} دقيقة" },
  "agentWords.today": "اليوم {time}",
  "agentWords.tomorrow": "غدًا {time}",
  "agentWords.now": "الآن",
  "agentWords.chip.scheduled": "مجدول",
  "agentWords.chip.checkIn": "تفقّد",
  "agentWords.chip.followUp": "متابعة",
  "agentWords.chip.automation": "أتمتة",
  "agentWords.askedBy": "بطلب من {name}",
  "agentWords.target.botChat": "محادثة البوت",
  "agentWords.target.inPlace": "في تلك السلسلة",
  "agentWords.target.quiet": "بصمت",
  "agentWords.target.room": "غرفة",
  "agentWords.minutes": "{count} د",
  "agentWords.hours": { one: "1 س", other: "{count} س" },
}

const tAgent = makeT(agentEn, agentAr)

/** The system line a run leaves where its reply threads under (spec §3), and the one a quiet run leaves. */
export const AUTOMATION_RUN_REF = "automation-run"
export const AUTOMATION_QUIET_REF = "automation-quiet"

const MIN = 60_000
const DAY = 24 * 60 * MIN

/** "9:00", "14:30": a 24-hour clock, no leading zero on the hour. */
export const clockShort = (hhmm: string) => `${Number(hhmm.slice(0, 2))}:${hhmm.slice(3, 5)}`

const sameDays = (a: ReadonlyArray<number>, b: ReadonlyArray<number>) =>
  a.length === b.length && b.every((d) => a.includes(d))

/** Sun–Thu or Mon–Fri: both read as weekdays, wherever the week starts. */
export const isWeekdays = (days: ReadonlyArray<number>) =>
  sameDays(days, [0, 1, 2, 3, 4]) || sameDays(days, [1, 2, 3, 4, 5])

/** A weekday's short name in the app's language (0 = Sunday). */
export const weekdayShort = (d: number) =>
  new Date(Date.UTC(2023, 0, 1 + d)).toLocaleDateString(intlTag() ?? "en-US", { weekday: "short", timeZone: "UTC" })

/** "30 min", "2 h", "1 h 30 min". */
export const durationWords = (minutes: number) => {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return [h ? tAgent("agentWords.hours", { count: h }) : null, m ? tAgent("agentWords.minutes", { count: m }) : null]
    .filter(Boolean)
    .join(" ")
}

/** "Every 30 min", "Every hour", "Every 2 days". */
export const everyWords = (minutes: number) =>
  minutes % DAY_MIN === 0
    ? tAgent("agentWords.everyDay", { count: minutes / DAY_MIN })
    : minutes % 60 === 0
      ? tAgent("agentWords.everyHour", { count: minutes / 60 })
      : tAgent("agentWords.everyMin", { count: minutes })
const DAY_MIN = 24 * 60

/** A trigger in a line: "Weekdays 9:00", "Every 30 min", "When someone joins". */
export const triggerWords = (when: AutomationTrigger, now: number = Date.now()): string => {
  switch (when._tag) {
    case "once":
      return tAgent("agentWords.once", { when: momentWords(when.at, now) })
    case "weekly": {
      const time = clockShort(when.time)
      if (when.days.length === 7) return tAgent("agentWords.daily", { time })
      if (isWeekdays(when.days)) return tAgent("agentWords.weekdays", { time })
      return tAgent("agentWords.weekly", { days: [...when.days].sort().map(weekdayShort).join(" "), time })
    }
    case "interval":
      return everyWords(when.minutes)
    case "check-in":
      return tAgent("agentWords.checkIn", { every: everyWords(when.minutes) })
    case "event":
      switch (when.event) {
        case "member-joined":
          return tAgent("agentWords.memberJoined")
        case "new-message":
          return tAgent("agentWords.newMessage")
        case "thread-closed":
          return tAgent("agentWords.threadClosed")
        case "tag-added":
          return when.tag ? tAgent("agentWords.tagAddedNamed", { tag: when.tag }) : tAgent("agentWords.tagAdded")
        case "no-reply":
          return tAgent("agentWords.noReply", { time: durationWords(when.idleMinutes ?? 60) })
      }
      return ""
    case "webhook":
      return tAgent("agentWords.webhook")
    case "connection":
      return tAgent("agentWords.connection")
  }
}

const hhmm = (at: number) => {
  const d = new Date(at)
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`
}

/** When it runs next, short: "in 5 min", "today 14:00", "tomorrow 9:00", "Tue 9:00". Local time. */
export const momentWords = (at: number, now: number = Date.now()): string => {
  const ahead = at - now
  if (ahead <= 0) return tAgent("agentWords.now")
  if (ahead < 60 * MIN) return tAgent("agentWords.inMin", { count: Math.max(1, Math.round(ahead / MIN)) })
  const day = (t: number) => new Date(t).toDateString()
  if (day(at) === day(now)) return tAgent("agentWords.today", { time: hhmm(at) })
  if (day(at) === day(now + DAY)) return tAgent("agentWords.tomorrow", { time: hhmm(at) })
  return `${weekdayShort(new Date(at).getDay())} ${hhmm(at)}`
}

/**
 * When a trigger fires next after `now`, like the server's scheduler: `weekly` at the next listed day and time in
 * `timeZone`, `interval` and `check-in` a step after the last run (or after now), `once` at its moment if still ahead.
 * Event, webhook and connection triggers have no time: null.
 */
export const nextAutomationAt = (
  when: AutomationTrigger,
  now: number,
  timeZone: string,
  lastRunAt: number | null = null,
): number | null => {
  switch (when._tag) {
    case "once":
      return when.at > now ? when.at : null
    case "interval":
    case "check-in": {
      const step = when.minutes * MIN
      const from = lastRunAt ?? now
      const next = from + step
      return next > now ? next : now + step - ((now - from) % step)
    }
    case "weekly": {
      const tz = safeZone(timeZone)
      const today = localParts(now, tz)
      const minutes = Number(when.time.slice(0, 2)) * 60 + Number(when.time.slice(3, 5))
      for (let k = 0; k <= 7; k++) {
        const u = new Date(Date.UTC(today.y, today.m - 1, today.d + k))
        if (!when.days.includes(u.getUTCDay())) continue
        const at = zonedInstant({ y: u.getUTCFullYear(), m: u.getUTCMonth() + 1, d: u.getUTCDate() }, minutes, tz)
        if (at > now) return at
      }
      return null
    }
    default:
      return null
  }
}

/** The chip on a reply an automation started: "Scheduled", "Check-in", "Follow-up". */
export const automationChip = (automation: { readonly kind: string }): string => {
  switch (automation.kind) {
    case "check-in":
      return tAgent("agentWords.chip.checkIn")
    case "once":
    case "follow-up":
      return tAgent("agentWords.chip.followUp")
    case "weekly":
    case "interval":
      return tAgent("agentWords.chip.scheduled")
    default:
      return tAgent("agentWords.chip.automation")
  }
}

export const askedByWords = (name: string) => tAgent("agentWords.askedBy", { name })

/** Where its reply goes, in a word ("A Room" for a conversation; the screen names the room). */
export const targetWords = (target: AutomationTarget) =>
  target._tag === "bot-chat"
    ? tAgent("agentWords.target.botChat")
    : target._tag === "in-place"
      ? tAgent("agentWords.target.inPlace")
      : target._tag === "quiet"
        ? tAgent("agentWords.target.quiet")
        : tAgent("agentWords.target.room")

/** A Bot's next automation to run, for its chat header capsule ("⏰ Weekdays 9:00 · Briefing"). */
export const nextAutomation = (automations: ReadonlyArray<Automation>): Automation | null =>
  automations.filter((a) => a.enabled && a.nextAt !== null).sort((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0))[0] ?? null
