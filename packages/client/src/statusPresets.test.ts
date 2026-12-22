import { assert, describe, it } from "@effect/vitest"
import {
  evaluateRules,
  type PlaceId,
  StatusRuleGroupDraft,
  type StatusRuleGroupId,
  zonedInstant,
} from "@nawah/contracts"
import { Schema } from "effect"
import { rulePlaceIds } from "./statusRules.ts"
import {
  defaultWorkDays,
  deviceRegion,
  NO_PLACE,
  orderWithNew,
  PRESET_TEXT_EN,
  sharedDays,
  STATUS_PRESETS,
  withDays,
} from "./statusPresets.ts"

const text = (k: keyof typeof PRESET_TEXT_EN) => PRESET_TEXT_EN[k]
const places = { office: "pl_o" as PlaceId, home: "pl_h" as PlaceId, gym: "pl_g" as PlaceId, campus: "pl_c" as PlaceId }

describe("status presets", () => {
  it("every template builds a valid group for both work weeks, with and without places", () => {
    for (const workDays of [
      [0, 1, 2, 3, 4],
      [1, 2, 3, 4, 5],
    ]) {
      for (const p of STATUS_PRESETS) {
        const full = p.build({ workDays, places }, text)
        assert.isTrue(Schema.is(StatusRuleGroupDraft)(full), p.id)
        // Without my places, the rules that need one wait at NO_PLACE; the rest still make a valid group.
        const bare = p.build({ workDays, places: {} }, text)
        assert.strictEqual(bare.rules.length, full.rules.length, p.id)
        const kept = bare.rules.filter((r) => !rulePlaceIds(r).includes(NO_PLACE))
        if (kept.length > 0) assert.isTrue(Schema.is(StatusRuleGroupDraft)({ ...bare, rules: kept }), p.id)
      }
    }
  })

  it("rule ids are unique", () => {
    const ids = STATUS_PRESETS.flatMap((p) =>
      p.build({ workDays: [0, 1, 2, 3, 4], places }, text).rules.map((r) => r.id),
    )
    assert.strictEqual(new Set(ids).size, ids.length)
  })

  it("hybrid work: remote at home, on site at the office, lunch, then off work, in Riyadh", () => {
    const g = STATUS_PRESETS.find((p) => p.id === "hybrid")!.build({ workDays: [0, 1, 2, 3, 4], places }, text)
    const group = { ...g, id: "sg_1" as StatusRuleGroupId }
    const at = (d: number, h: number, m = 0) => zonedInstant({ y: 2026, m: 12, d }, h * 60 + m, "Asia/Riyadh")
    const name = (t: number, inOffice: boolean) => {
      const r = evaluateRules({
        groups: [group],
        places: new Map(inOffice ? [[places.office, { inside: true, at: t - 60_000 }]] : []),
        now: t,
        timeZone: "Asia/Riyadh",
        pausedUntil: null,
      })
      return group.rules.find((x) => x.id === r?.ruleId)?.name ?? null
    }
    assert.strictEqual(name(at(20, 10), false), "Working remotely") // Sunday
    assert.strictEqual(name(at(20, 10), true), "On site")
    assert.strictEqual(name(at(20, 12, 45), true), "Lunch")
    assert.strictEqual(name(at(20, 19), false), "Off work")
    assert.strictEqual(name(at(25, 11), false), "Weekend") // Friday
  })

  it("one Days row: a rule set's shared days, and moving them moves the weekend too", () => {
    const g = STATUS_PRESETS.find((p) => p.id === "hybrid")!.build({ workDays: [0, 1, 2, 3, 4], places }, text)
    assert.deepStrictEqual(sharedDays(g.rules), [0, 1, 2, 3, 4])
    const moved = withDays(g.rules, [0, 1, 2, 3, 4], [5, 1, 2, 3, 4])
    assert.deepStrictEqual(sharedDays(moved), [1, 2, 3, 4, 5])
    const weekend = moved.find((r) => r.name === "Weekend")!
    assert.deepStrictEqual(weekend.when._tag === "schedule" ? weekend.when.days : null, [0, 6])
    const onSite = moved.find((r) => r.name === "On site")!
    assert.deepStrictEqual(onSite.only?.days, [1, 2, 3, 4, 5])
    const everyDay = withDays(g.rules, [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5, 6])
    assert.isUndefined(everyDay.find((r) => r.name === "Weekend"))
    assert.deepStrictEqual(sharedDays(everyDay), [0, 1, 2, 3, 4, 5, 6])
    const gym = STATUS_PRESETS.find((p) => p.id === "gym")!.build({ workDays: [0, 1, 2, 3, 4], places }, text)
    assert.isNull(sharedDays(gym.rules))
  })

  it("the work week follows the region, by time zone first", () => {
    assert.deepStrictEqual(defaultWorkDays(deviceRegion("Asia/Riyadh", "en-US")), [0, 1, 2, 3, 4])
    assert.deepStrictEqual(defaultWorkDays(deviceRegion("America/New_York", "en-US")), [1, 2, 3, 4, 5])
    assert.deepStrictEqual(defaultWorkDays(deviceRegion("Europe/London", "ar-SA")), [0, 1, 2, 3, 4])
    assert.deepStrictEqual(defaultWorkDays(deviceRegion(undefined, undefined)), [1, 2, 3, 4, 5])
  })

  it("a new group lands by rank: events above work, sleep last", () => {
    const g = (id: string, presetId: string | null) => ({ id: id as StatusRuleGroupId, presetId })
    const list = [g("gym", "gym"), g("hyb", "hybrid"), g("sleep", "sleep")]
    assert.deepStrictEqual(orderWithNew([...list, g("fam", "family")], "fam" as StatusRuleGroupId, 0), [
      "gym",
      "fam",
      "hyb",
      "sleep",
    ])
    assert.deepStrictEqual(orderWithNew([...list, g("cls", "classes")], "cls" as StatusRuleGroupId, 1), [
      "gym",
      "hyb",
      "cls",
      "sleep",
    ])
    assert.deepStrictEqual(orderWithNew([...list, g("s2", "sleep")], "s2" as StatusRuleGroupId, 2), [
      "gym",
      "hyb",
      "sleep",
      "s2",
    ])
  })
})
