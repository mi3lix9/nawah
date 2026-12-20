import { assert, describe, it } from "@effect/vitest"
import {
  EMPTY_STATUS_RULES,
  type PlaceId,
  type StatusRule,
  type StatusRuleGroup,
  type StatusRuleGroupId,
  type StatusRuleId,
  StatusRulesState,
} from "@nawah/contracts"
import { Schema } from "effect"
import { activeRule, moveGroup, rulesPaused, watchedPlaceIds, weekOrder } from "./statusRules.ts"
import { applyLive, emptyStore } from "./index.ts"

const r = (id: string, when: StatusRule["when"], enabled = true): StatusRule => ({
  id: id as StatusRuleId,
  name: id,
  emoji: "⭐",
  enabled,
  when,
  only: null,
  set: { dnd: false, away: false },
  maxMinutes: null,
})
const g = (id: string, rules: Array<StatusRule>, enabled = true): StatusRuleGroup => ({
  id: id as StatusRuleGroupId,
  name: id,
  emoji: "⭐",
  presetId: null,
  enabled,
  rules,
})
const office = "pl_o" as PlaceId
const home = "pl_h" as PlaceId
const gym = "pl_g" as PlaceId

describe("status rule selectors", () => {
  const state: StatusRulesState = {
    ...EMPTY_STATUS_RULES,
    groups: [
      g("sg_a", [r("sr_1", { _tag: "place", placeId: office }), r("sr_2", { _tag: "place", placeId: gym }, false)]),
      g("sg_b", [r("sr_3", { _tag: "between", fromPlaceId: home, toPlaceId: office, maxMinutes: 60 })]),
      g("sg_c", [r("sr_4", { _tag: "place", placeId: gym })], false),
    ],
    active: { groupId: "sg_b" as StatusRuleGroupId, ruleId: "sr_3" as StatusRuleId, since: 1 as never },
  }
  it("finds the active rule and its group", () => {
    assert.strictEqual(activeRule(state)?.group.id, "sg_b")
    assert.isNull(activeRule(EMPTY_STATUS_RULES))
  })
  it("watches only places of rules that are on", () => {
    assert.deepStrictEqual(watchedPlaceIds(state), [office, home])
  })
  it("moves a group and stops at the ends", () => {
    assert.deepStrictEqual(moveGroup(state.groups, "sg_c" as StatusRuleGroupId, -1), ["sg_a", "sg_c", "sg_b"])
    assert.isNull(moveGroup(state.groups, "sg_a" as StatusRuleGroupId, -1))
  })
  it("pause and week order", () => {
    assert.isTrue(rulesPaused({ ...state, pausedUntil: 10 as never }, 5))
    assert.isFalse(rulesPaused({ ...state, pausedUntil: 10 as never }, 10))
    assert.strictEqual(weekOrder([0, 1, 2, 3, 4])[0], 0)
    assert.strictEqual(weekOrder([1, 2, 3, 4, 5])[0], 1)
  })
  it("StatusRulesChanged replaces the store's rules; a payload without `inside` decodes", () => {
    const decoded = Schema.decodeUnknownSync(StatusRulesState)({
      groups: [],
      places: [],
      pausedUntil: null,
      timeZone: "UTC",
      active: null,
      nextChangeAt: null,
    })
    assert.deepStrictEqual(decoded.inside, [])
    const next = applyLive(emptyStore, { _tag: "StatusRulesChanged", state: decoded }, { openConversationId: null })
    assert.strictEqual(next.statusRules.timeZone, "UTC")
  })
})
