import {
  localParts,
  safeZone,
  windowSince,
  zonedInstant,
  type AutomationTrigger,
  type Initiative,
  type ScheduleWindow,
} from "@nawah/contracts"

// When an automation fires, as pure functions of the clock (specs/bot-platform/SPEC.md §3). Times are Unix millis;
// `weekly` times and `activeHours` are read in the automation's IANA time zone.

const MINUTE = 60_000

/** A run that starts this long after it was due counts as `missed` (the server or the computer was down). */
export const LATE_AFTER_MS = 2 * MINUTE

/** After this many silent check-ins in a row the interval doubles, then doubles again (at most 4×). */
export const BACKOFF_AFTER = 3
export const MAX_BACKOFF = 4

/** The factor a check-in's interval is stretched by after `silentStreak` silent runs in a row. */
export const backoffFactor = (silentStreak: number): number =>
  silentStreak < BACKOFF_AFTER ? 1 : Math.min(MAX_BACKOFF, 2 ** (silentStreak - BACKOFF_AFTER + 1))

const clockMinutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

/** The first moment strictly after `after` that a `weekly` trigger fires in `tz`. */
export const nextWeekly = (days: ReadonlyArray<number>, time: string, after: number, tz: string): number => {
  const zone = safeZone(tz)
  const today = localParts(after, zone)
  const minutes = clockMinutes(time)
  for (let k = 0; k <= 8; k++) {
    const u = new Date(Date.UTC(today.y, today.m - 1, today.d + k))
    if (!days.includes(u.getUTCDay())) continue
    const at = zonedInstant({ y: u.getUTCFullYear(), m: u.getUTCMonth() + 1, d: u.getUTCDate() }, minutes, zone)
    if (at > after) return at
  }
  // Unreachable with at least one day; a week on keeps the row from spinning.
  return after + 7 * 24 * 60 * MINUTE
}

/**
 * When a trigger fires next after `after`, or null for triggers that don't run on a clock (event, webhook,
 * connection) and for a `once` that has passed. `silentStreak` stretches a check-in.
 */
export const nextAt = (when: AutomationTrigger, after: number, tz: string, silentStreak = 0): number | null => {
  switch (when._tag) {
    case "once":
      return when.at > after ? when.at : null
    case "weekly":
      return nextWeekly(when.days, when.time, after, tz)
    case "interval":
      return after + when.minutes * MINUTE
    case "check-in":
      return after + when.minutes * MINUTE * backoffFactor(silentStreak)
    default:
      return null
  }
}

/** True when `t` is inside the weekly window (null: any time). */
export const inActiveHours = (window: ScheduleWindow | null, t: number, tz: string): boolean =>
  window === null || windowSince(window, t, safeZone(tz)) !== null

/**
 * The next moment at or after `t` the window is open, scanning in 15-minute steps for up to 8 days; null when the
 * window never opens (it always does for a valid one).
 */
export const nextOpen = (window: ScheduleWindow | null, t: number, tz: string): number | null => {
  if (inActiveHours(window, t, tz)) return t
  const step = 15 * MINUTE
  const start = Math.ceil(t / step) * step
  for (let at = start; at < t + 8 * 24 * 60 * MINUTE; at += step) if (inActiveHours(window, at, tz)) return at
  return null
}

export interface Fold {
  /** When the run is due: the first tick that was missed (or the one tick that is due now). */
  readonly dueAt: number
  /** Ticks folded into this one run. */
  readonly ticks: number
  /** The run starts late enough to count as missed. */
  readonly late: boolean
  /** The next tick after now, or null when the trigger is done (a `once`). */
  readonly nextAt: number | null
}

/**
 * A due automation at `now`: every tick from `dueAt` up to `now` folds into one run, and the next tick is the first
 * one after `now` (missed ticks are never run one by one).
 */
export const fold = (when: AutomationTrigger, dueAt: number, now: number, tz: string, silentStreak = 0): Fold => {
  let ticks = 0
  let t: number | null = dueAt
  // Counts the missed ticks, at most a few hundred (a 15-minute interval over a few days).
  while (t !== null && t <= now && ticks < 1000) {
    ticks++
    t = nextAt(when, t, tz, silentStreak)
  }
  return {
    dueAt,
    ticks: Math.max(ticks, 1),
    late: now - dueAt > LATE_AFTER_MS,
    nextAt: t === null ? null : t > now ? t : nextAt(when, now, tz, silentStreak),
  }
}

export type SkipReason = "paused" | "initiative" | "active-hours" | "busy"

/** Why a woken automation is not run (outcome `skipped`), or null when it runs. SPEC §3 "Skips". */
export const skipReason = (input: {
  readonly paused: boolean
  readonly initiative: Initiative
  readonly kind: AutomationTrigger["_tag"]
  readonly createdBy: "owner" | "bot"
  readonly activeHours: ScheduleWindow | null
  readonly timeZone: string
  readonly now: number
  /** The automation's previous run is still queued or running. */
  readonly busy: boolean
}): SkipReason | null => {
  if (input.paused) return "paused"
  if (input.initiative === "off") return "initiative"
  if (input.initiative === "schedules" && (input.kind === "check-in" || input.createdBy === "bot")) return "initiative"
  if (!inActiveHours(input.activeHours, input.now, input.timeZone)) return "active-hours"
  if (input.busy) return "busy"
  return null
}

/** Why it was skipped, in words, for the run's summary. */
export const SKIP_WORDS: Record<SkipReason, string> = {
  paused: "The Bot is paused",
  initiative: "The Bot's initiative doesn't allow this automation",
  "active-hours": "Outside active hours",
  busy: "The previous run hasn't ended",
}

const pad = (n: number) => String(n).padStart(2, "0")
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

/** Why a clock trigger fired, in words: "Weekdays 09:00", "Every 30 min", "Check-in". */
export const reasonOf = (when: AutomationTrigger): string => {
  switch (when._tag) {
    case "once":
      return "Scheduled"
    case "weekly": {
      const days = [...when.days].sort()
      const label =
        days.length === 7
          ? "Every day"
          : days.join() === "1,2,3,4,5"
            ? "Weekdays"
            : days.map((d) => DAY_NAMES[d]).join(", ")
      return `${label} ${when.time}`
    }
    case "interval":
      return `Every ${when.minutes} min`
    case "check-in":
      return "Check-in"
    case "webhook":
      return "Webhook"
    case "event":
      return "Event"
    case "connection":
      return "New message"
  }
}

/** A short local time for words, e.g. "14:05". */
export const clockOf = (t: number, tz: string): string => {
  const p = localParts(t, safeZone(tz))
  return `${pad(Math.floor(p.minutes / 60))}:${pad(p.minutes % 60)}`
}
