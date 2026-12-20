import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  evaluateRules,
  manualHolds,
  nextRulesChange,
  type PlaceId,
  type PlaceSignal,
  type RulesInput,
  type StatusRule,
  type StatusRuleGroup,
  type StatusRuleGroupId,
  type StatusRuleId,
  StatusRulesState,
  zonedInstant,
} from "./index.ts"

const RIYADH = "Asia/Riyadh" // UTC+3, no DST
const MIN = 60_000
const HOUR = 60 * MIN
/** Riyadh wall clock → instant. 2026-12-20 is a Sunday. */
const at = (d: number, hh: number, mm = 0) => zonedInstant({ y: 2026, m: 12, d }, hh * 60 + mm, RIYADH)

const office = "pl_office" as PlaceId
const home = "pl_home" as PlaceId
const SUN_THU = [0, 1, 2, 3, 4]

let n = 0
const rule = (name: string, when: StatusRule["when"], extra: Partial<StatusRule> = {}): StatusRule => ({
  id: `sr_${++n}` as StatusRuleId,
  name,
  emoji: "⭐",
  enabled: true,
  when,
  only: null,
  set: { text: name, dnd: false, away: false },
  maxMinutes: null,
  ...extra,
})
const group = (rules: Array<StatusRule>, enabled = true): StatusRuleGroup => ({
  id: `sg_${++n}` as StatusRuleGroupId,
  name: "G",
  emoji: "⭐",
  presetId: null,
  enabled,
  rules,
})

const lunch = rule("Lunch", { _tag: "schedule", days: SUN_THU, start: "12:30", end: "13:30" })
const onSite = rule(
  "On site",
  { _tag: "place", placeId: office },
  { only: { days: SUN_THU, start: "07:00", end: "18:00" } },
)
const remote = rule("Remote", { _tag: "schedule", days: SUN_THU, start: "09:00", end: "17:00" })
const offWork = rule("Off work", { _tag: "schedule", days: [0, 1, 2, 3, 4, 5, 6], start: "17:00", end: "09:00" })
const hybrid = group([lunch, onSite, remote, offWork])

const input = (
  now: number,
  places: Array<[PlaceId, PlaceSignal]> = [],
  extra: Partial<RulesInput> = {},
): RulesInput => ({
  groups: [hybrid],
  places: new Map(places),
  now,
  timeZone: RIYADH,
  pausedUntil: null,
  ...extra,
})

const winner = (i: RulesInput) => evaluateRules(i)?.ruleId ?? null

describe("status rules engine", () => {
  it("hybrid work through a Sunday at the office", () => {
    const arrived: [PlaceId, PlaceSignal] = [office, { inside: true, at: at(20, 8, 52) }]
    assert.strictEqual(winner(input(at(20, 8, 0))), offWork.id) // the night before runs past midnight
    assert.strictEqual(winner(input(at(20, 9, 30))), remote.id) // no phone signal: Remote
    assert.strictEqual(winner(input(at(20, 9, 30), [arrived])), onSite.id)
    assert.deepStrictEqual(evaluateRules(input(at(20, 9, 30), [arrived]))?.since, at(20, 8, 52))
    assert.strictEqual(winner(input(at(20, 12, 45), [arrived])), lunch.id) // lunch beats the office
    assert.strictEqual(winner(input(at(20, 18, 30), [arrived])), offWork.id) // the "only" window ended at 18:00
  })

  it("an overnight window starts on its own day and ends the next morning", () => {
    const sleep = rule("Sleep", { _tag: "schedule", days: [5], start: "23:00", end: "07:00" }) // Friday night only
    const i = (t: number) => input(t, [], { groups: [group([sleep])] })
    assert.strictEqual(winner(i(at(25, 23, 30))), sleep.id) // Fri 23:30
    assert.strictEqual(winner(i(at(26, 6, 59))), sleep.id) // Sat 06:59
    assert.strictEqual(winner(i(at(26, 7, 0))), null)
    assert.strictEqual(winner(i(at(24, 23, 30))), null) // Thursday night
  })

  it("a place signal older than 12 hours is ignored", () => {
    const old: [PlaceId, PlaceSignal] = [office, { inside: true, at: at(20, 9) - 13 * HOUR }]
    const gym = rule("Gym", { _tag: "place", placeId: office })
    assert.strictEqual(winner(input(at(20, 9), [old], { groups: [group([gym])] })), null)
  })

  it("between two places runs from leaving the first until arriving or the time runs out", () => {
    const commute = rule("On the way", { _tag: "between", fromPlaceId: home, toPlaceId: office, maxMinutes: 60 })
    const i = (t: number, places: Array<[PlaceId, PlaceSignal]>) => input(t, places, { groups: [group([commute])] })
    const left: [PlaceId, PlaceSignal] = [home, { inside: false, at: at(20, 8) }]
    assert.strictEqual(winner(i(at(20, 8, 20), [left])), commute.id)
    assert.strictEqual(winner(i(at(20, 9, 1), [left])), null) // more than 60 min
    assert.strictEqual(winner(i(at(20, 8, 30), [left, [office, { inside: true, at: at(20, 8, 29) }]])), null)
    assert.strictEqual(winner(i(at(20, 8, 30), [[home, { inside: true, at: at(20, 8) }]])), null)
  })

  it("maxMinutes caps a rule from its start", () => {
    const gym = rule("Gym", { _tag: "place", placeId: office }, { maxMinutes: 180 })
    const i = (t: number) => input(t, [[office, { inside: true, at: at(20, 6) }]], { groups: [group([gym])] })
    assert.strictEqual(winner(i(at(20, 8, 59))), gym.id)
    assert.strictEqual(winner(i(at(20, 9))), null)
    assert.strictEqual(nextRulesChange(i(at(20, 8))), at(20, 9))
  })

  it("list order decides, disabled groups and rules are skipped, pause stops everything", () => {
    const a = rule("A", { _tag: "schedule", days: [0], start: "00:00", end: "00:00" }) // all Sunday
    const b = rule("B", { _tag: "schedule", days: [0], start: "00:00", end: "00:00" })
    const t = at(20, 10)
    assert.strictEqual(winner(input(t, [], { groups: [group([a]), group([b])] })), a.id)
    assert.strictEqual(winner(input(t, [], { groups: [group([a], false), group([b])] })), b.id)
    assert.strictEqual(winner(input(t, [], { groups: [group([{ ...a, enabled: false }, b])] })), b.id)
    assert.strictEqual(winner(input(t, [], { groups: [group([a])], pausedUntil: t + HOUR })), null)
    assert.strictEqual(nextRulesChange(input(t, [], { groups: [group([a])], pausedUntil: t + HOUR })), t + HOUR)
  })

  it("a date rule runs once between two local times", () => {
    const trip = rule("Trip", { _tag: "date", from: "2026-12-24T00:00", to: "2026-12-27T00:00" })
    const i = (t: number) => input(t, [], { groups: [group([trip])] })
    assert.strictEqual(winner(i(at(23, 23, 59))), null)
    assert.strictEqual(winner(i(at(25, 12))), trip.id)
    assert.strictEqual(winner(i(at(27, 0))), null)
  })

  it("the next change is the next window edge", () => {
    assert.strictEqual(nextRulesChange(input(at(20, 10))), at(20, 12, 30))
    assert.strictEqual(nextRulesChange(input(at(20, 12, 30))), at(20, 13, 30))
  })

  it("follows DST in a zone that has it", () => {
    // Europe/Berlin moves from UTC+1 to UTC+2 on 2026-03-29.
    const nine = rule("Nine", { _tag: "schedule", days: [0, 1, 2, 3, 4, 5, 6], start: "09:00", end: "10:00" })
    const g = [group([nine])]
    const berlin = (iso: string) => input(Date.parse(iso), [], { groups: g, timeZone: "Europe/Berlin" })
    assert.strictEqual(winner(berlin("2026-03-28T08:30:00Z")), nine.id) // 09:30 CET
    assert.strictEqual(winner(berlin("2026-03-30T07:30:00Z")), nine.id) // 09:30 CEST
    assert.strictEqual(winner(berlin("2026-03-30T08:30:00Z")), null) // 10:30 CEST
  })

  it("an unknown zone falls back to UTC", () => {
    const all = rule("All", { _tag: "schedule", days: [0], start: "00:00", end: "00:00" })
    assert.strictEqual(
      winner(input(Date.parse("2026-12-20T12:00:00Z"), [], { groups: [group([all])], timeZone: "Mars/Base" })),
      all.id,
    )
  })

  it("a manual status holds until its time, or while the same rule wins", () => {
    const t = at(20, 10)
    const active = { groupId: hybrid.id, ruleId: remote.id, since: at(20, 9) }
    assert.isTrue(manualHolds({ custom: { text: "Meeting" }, heldRule: remote.id }, active, t))
    assert.isFalse(
      manualHolds({ custom: { text: "Meeting" }, heldRule: remote.id }, { ...active, ruleId: lunch.id }, t),
    )
    assert.isTrue(manualHolds({ custom: { text: "Meeting", until: t + MIN }, heldRule: null }, active, t))
    assert.isFalse(manualHolds({ custom: { text: "Meeting", until: t }, heldRule: null }, active, t))
    assert.isTrue(manualHolds({ custom: null, heldRule: null }, null, t)) // no rules at all: as before
  })

  it("a state from an older server decodes without `inside`", () => {
    const s = Schema.decodeUnknownSync(StatusRulesState)({
      groups: [],
      places: [],
      pausedUntil: null,
      timeZone: null,
      active: null,
      nextChangeAt: null,
    })
    assert.deepStrictEqual(s.inside, [])
  })
})
