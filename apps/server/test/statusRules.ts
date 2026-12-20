import type { StatusRule, StatusRuleGroupDraft, StatusRuleId } from "@nawah/contracts"

// Builders for the status rule tests.

/** A rule that is on every day, all day, unless told otherwise. */
export const rule = (id: string, over: Partial<StatusRule> = {}): StatusRule => ({
  id: id as StatusRuleId,
  name: id,
  emoji: "🌙",
  enabled: true,
  when: { _tag: "schedule", days: [0, 1, 2, 3, 4, 5, 6], start: "00:00", end: "00:00" },
  only: null,
  set: { text: id, dnd: false, away: false },
  maxMinutes: null,
  ...over,
})

export const group = (rules: ReadonlyArray<StatusRule>, name = "Mine"): StatusRuleGroupDraft => ({
  name,
  emoji: "⏰",
  presetId: null,
  enabled: true,
  rules,
})

const pad = (n: number) => String(n).padStart(2, "0")
/** `HH:MM` in UTC (the tests run in a zone with no time zone set, which the engine reads as UTC). */
export const hhmm = (ms: number) => `${pad(new Date(ms).getUTCHours())}:${pad(new Date(ms).getUTCMinutes())}`

export const MIN = 60_000

/** A schedule trigger that is on every day from `fromMs` to `toMs` (both on whole minutes). */
export const between = (fromMs: number, toMs: number): StatusRule["when"] => ({
  _tag: "schedule",
  days: [0, 1, 2, 3, 4, 5, 6],
  start: hhmm(fromMs),
  end: hhmm(toMs),
})
