import type { CustomStatus } from "./person.ts"
import {
  type ActiveRule,
  PLACE_STALE_MS,
  type PlaceId,
  type RuleTrigger,
  type ScheduleWindow,
  type StatusRule,
  type StatusRuleGroup,
} from "./statusRules.ts"

// The status rule engine: pure functions shared by the server and the in-memory fake. Times are Unix millis; every
// clock time and date in a rule is read in the person's IANA time zone.

/** What my devices last reported for a place: the newest report wins. */
export interface PlaceSignal {
  readonly inside: boolean
  readonly at: number
}

export interface RulesInput {
  readonly groups: ReadonlyArray<StatusRuleGroup>
  readonly places: ReadonlyMap<PlaceId, PlaceSignal>
  readonly now: number
  readonly timeZone: string | null
  readonly pausedUntil: number | null
}

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

const formatters = new Map<string, Intl.DateTimeFormat>()
const formatter = (tz: string): Intl.DateTimeFormat => {
  let f = formatters.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
    formatters.set(tz, f)
  }
  return f
}

/** A zone Intl knows, else UTC. */
export const safeZone = (tz: string | null): string => {
  if (!tz) return "UTC"
  try {
    formatter(tz)
    return tz
  } catch {
    return "UTC"
  }
}

interface LocalDate {
  readonly y: number
  readonly m: number
  readonly d: number
}

/** The wall clock at `t` in `tz`: date, weekday (0 = Sunday) and minutes since midnight. */
export const localParts = (t: number, tz: string): LocalDate & { weekday: number; minutes: number } => {
  const parts: Record<string, number> = {}
  for (const p of formatter(tz).formatToParts(new Date(t))) if (p.type !== "literal") parts[p.type] = Number(p.value)
  const y = parts.year!
  const m = parts.month!
  const d = parts.day!
  return { y, m, d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay(), minutes: parts.hour! * 60 + parts.minute! }
}

/** How far `tz` is ahead of UTC at `t`. */
const offsetAt = (t: number, tz: string): number => {
  const p: Record<string, number> = {}
  for (const x of formatter(tz).formatToParts(new Date(t))) if (x.type !== "literal") p[x.type] = Number(x.value)
  const asUtc = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!)
  return asUtc - Math.floor(t / 1000) * 1000
}

/** The instant a wall-clock time happens in `tz` (a time skipped by a DST jump lands just after it). */
export const zonedInstant = (date: LocalDate, minutes: number, tz: string): number => {
  const guess = Date.UTC(date.y, date.m - 1, date.d, 0, minutes)
  const first = guess - offsetAt(guess, tz)
  const second = guess - offsetAt(first, tz)
  return second
}

const addDays = (date: LocalDate, days: number): LocalDate & { weekday: number } => {
  const u = new Date(Date.UTC(date.y, date.m - 1, date.d + days))
  return { y: u.getUTCFullYear(), m: u.getUTCMonth() + 1, d: u.getUTCDate(), weekday: u.getUTCDay() }
}

const clockMinutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

/** The window's occurrence that starts on `date`: [start, end). */
const occurrence = (w: ScheduleWindow, date: LocalDate, tz: string): readonly [number, number] => {
  const s = clockMinutes(w.start)
  const e = clockMinutes(w.end)
  const start = zonedInstant(date, s, tz)
  const end = zonedInstant(e <= s ? addDays(date, 1) : date, e, tz)
  return [start, end]
}

/** When the current occurrence of the window started, or null when it isn't on now. */
export const windowSince = (w: ScheduleWindow, t: number, tz: string): number | null => {
  const today = localParts(t, tz)
  for (const k of [0, -1]) {
    const day = addDays(today, k)
    if (!w.days.includes(day.weekday)) continue
    const [start, end] = occurrence(w, day, tz)
    if (start <= t && t < end) return start
  }
  return null
}

/** Every start and end of the window from yesterday to a week ahead. */
const windowEdges = (w: ScheduleWindow, t: number, tz: string): Array<number> => {
  const today = localParts(t, tz)
  const out: Array<number> = []
  for (let k = -1; k <= 8; k++) {
    const day = addDays(today, k)
    if (!w.days.includes(day.weekday)) continue
    out.push(...occurrence(w, day, tz))
  }
  return out
}

const parseLocal = (s: string, tz: string): number =>
  zonedInstant(
    { y: Number(s.slice(0, 4)), m: Number(s.slice(5, 7)), d: Number(s.slice(8, 10)) },
    clockMinutes(s.slice(11, 16)),
    tz,
  )

/** A fresh signal for the place, or undefined. */
const signal = (input: RulesInput, id: PlaceId): PlaceSignal | undefined => {
  const s = input.places.get(id)
  return s && input.now - s.at < PLACE_STALE_MS ? s : undefined
}

/** When the trigger's current run started, or null when it isn't on. */
export const triggerSince = (when: RuleTrigger, input: RulesInput): number | null => {
  const tz = safeZone(input.timeZone)
  const t = input.now
  switch (when._tag) {
    case "schedule":
      return windowSince(when, t, tz)
    case "date": {
      const from = parseLocal(when.from, tz)
      const to = parseLocal(when.to, tz)
      return from <= t && t < to ? from : null
    }
    case "place": {
      const s = signal(input, when.placeId)
      return s?.inside ? s.at : null
    }
    case "between": {
      const from = signal(input, when.fromPlaceId)
      if (!from || from.inside) return null
      if (signal(input, when.toPlaceId)?.inside) return null
      return t - from.at < when.maxMinutes * MINUTE ? from.at : null
    }
  }
}

/** When the rule's current run started, or null when it doesn't apply now. */
export const ruleSince = (rule: StatusRule, input: RulesInput): number | null => {
  if (!rule.enabled) return null
  const since = triggerSince(rule.when, input)
  if (since === null) return null
  if (rule.only && windowSince(rule.only, input.now, safeZone(input.timeZone)) === null) return null
  if (rule.maxMinutes !== null && input.now >= since + rule.maxMinutes * MINUTE) return null
  return since
}

export const isPaused = (pausedUntil: number | null, now: number): boolean => pausedUntil !== null && pausedUntil > now

/** The first matching rule in list order (groups, then their rules), or null. Paused: null. */
export const evaluateRules = (input: RulesInput): ActiveRule | null => {
  if (isPaused(input.pausedUntil, input.now)) return null
  for (const g of input.groups) {
    if (!g.enabled) continue
    for (const r of g.rules) {
      const since = ruleSince(r, input)
      if (since !== null) return { groupId: g.id, ruleId: r.id, since }
    }
  }
  return null
}

/**
 * The next moment the result of `evaluateRules` may change on its own (a window edge, a date, a cap, a place signal
 * going stale, the end of a pause). Place arrivals come as events, so they aren't in it. Null when nothing is due
 * within the next week.
 */
export const nextRulesChange = (input: RulesInput): number | null => {
  const tz = safeZone(input.timeZone)
  const t = input.now
  const out: Array<number> = []
  if (input.pausedUntil !== null && input.pausedUntil > t) out.push(input.pausedUntil)
  for (const g of input.groups) {
    if (!g.enabled) continue
    for (const r of g.rules) {
      if (!r.enabled) continue
      const w = r.when
      if (w._tag === "schedule") out.push(...windowEdges(w, t, tz))
      else if (w._tag === "date") out.push(parseLocal(w.from, tz), parseLocal(w.to, tz))
      else if (w._tag === "place") {
        const s = input.places.get(w.placeId)
        if (s) out.push(s.at + PLACE_STALE_MS)
      } else {
        const s = input.places.get(w.fromPlaceId)
        if (s) out.push(s.at + w.maxMinutes * MINUTE, s.at + PLACE_STALE_MS)
      }
      if (r.only) out.push(...windowEdges(r.only, t, tz))
      if (r.maxMinutes !== null) {
        const since = triggerSince(w, input)
        if (since !== null) out.push(since + r.maxMinutes * MINUTE)
      }
    }
  }
  const next = out.filter((x) => x > t && x <= t + 8 * DAY)
  return next.length === 0 ? null : Math.min(...next)
}

/** The rule as a custom status (null when it sets neither emoji nor text). */
export const ruleCustom = (rule: StatusRule): CustomStatus | null => {
  const { emoji, text } = rule.set
  if (!emoji && !text) return null
  return { ...(emoji ? { emoji } : {}), ...(text ? { text } : {}) }
}

export const findRule = (
  groups: ReadonlyArray<StatusRuleGroup>,
  ruleId: string,
): { group: StatusRuleGroup; rule: StatusRule } | null => {
  for (const group of groups) for (const rule of group.rules) if (rule.id === ruleId) return { group, rule }
  return null
}

/** Places a fresh signal says I'm inside. */
export const insidePlaces = (places: ReadonlyMap<PlaceId, PlaceSignal>, now: number): Array<PlaceId> =>
  [...places].filter(([, s]) => s.inside && now - s.at < PLACE_STALE_MS).map(([id]) => id)

/**
 * The manual-status hand-back (owner decision 2026-12-20). A status I set by hand holds until its `until`; without
 * one, it holds only while the rule that was active when I set it (`heldRule`, null for none) is still the winner.
 * Returns whether the manual status still wins.
 */
export const manualHolds = (
  manual: { readonly custom: CustomStatus | null; readonly heldRule: string | null } | null,
  active: ActiveRule | null,
  now: number,
): boolean => {
  if (!manual) return false
  if (manual.custom?.until !== undefined) return manual.custom.until > now
  return (active?.ruleId ?? null) === manual.heldRule
}
