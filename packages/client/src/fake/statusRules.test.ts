import { assert, describe, it } from "@effect/vitest"
import type { LiveEvent, PlaceId, StatusRule, StatusRuleGroupDraft, StatusRuleId } from "@nawah/contracts"
import { FakeDb, FakeError } from "./db.ts"

const ALL = [0, 1, 2, 3, 4, 5, 6]
const H = 60 * 60 * 1000

const fresh = () => {
  // 2026-12-21 10:00 UTC.
  let t = Date.UTC(2026, 11, 21, 10, 0)
  const db = new FakeDb(() => t)
  db.delay = 0
  db.statusRules.setTimeZone("UTC")
  const events: Array<LiveEvent> = []
  db.listen((e) => events.push(e))
  const me = () => db.status.get(db.meId)!
  return { db, events, me, at: (hhmm: string) => (t = Date.UTC(2026, 11, 21, +hhmm.slice(0, 2), +hhmm.slice(3))) }
}

let n = 0
const rule = (patch: Partial<StatusRule> = {}): StatusRule => ({
  id: `sr_t${++n}` as StatusRuleId,
  name: "Work",
  emoji: "💼",
  enabled: true,
  when: { _tag: "schedule", days: ALL, start: "09:00", end: "17:00" },
  only: null,
  set: { emoji: "💼", text: "Working", dnd: false, away: false },
  maxMinutes: null,
  ...patch,
})
const group = (rules: Array<StatusRule>, name = "Mine"): StatusRuleGroupDraft => ({
  name,
  emoji: "⚙️",
  presetId: null,
  enabled: true,
  rules,
})

const refuses = (f: () => unknown, tag: FakeError["tag"]) => {
  try {
    f()
  } catch (e) {
    assert.instanceOf(e, FakeError)
    assert.strictEqual((e as FakeError).tag, tag)
    return
  }
  assert.fail(`expected ${tag}`)
}

describe("fake status rules", () => {
  it("a new account has no rules", () => {
    const { db } = fresh()
    const s = db.statusRules.state
    assert.deepStrictEqual([s.groups, s.places, s.active, s.pausedUntil], [[], [], null, null])
  })

  it("an active rule sets my status and pushes StatusRulesChanged and PresenceChanged", () => {
    const { db, events, me } = fresh()
    const r = rule({ set: { emoji: "☕", text: "Lunch", dnd: false, away: true } })
    const state = db.statusRules.saveGroup(null, group([r]))
    assert.strictEqual(state.active?.ruleId, r.id)
    assert.deepStrictEqual(me().custom, { emoji: "☕", text: "Lunch" })
    assert.strictEqual(me().presence, "away")
    assert.isTrue(events.some((e) => e._tag === "StatusRulesChanged"))
    assert.isTrue(events.some((e) => e._tag === "PresenceChanged" && e.presence === "away"))
  })

  it("a manual status holds until the next rule starts, then the rules take over", () => {
    const { db, me, at } = fresh()
    const work = rule()
    const evening = rule({
      when: { _tag: "schedule", days: ALL, start: "17:00", end: "09:00" },
      set: { emoji: "🌙", text: "Off work", dnd: true, away: false },
    })
    db.statusRules.saveGroup(null, group([work, evening]))
    db.setStatus({ emoji: "🎧", text: "In a meeting" }, false)
    assert.strictEqual(me().custom?.text, "In a meeting")
    at("16:59")
    db.statusRules.evaluate()
    assert.strictEqual(me().custom?.text, "In a meeting")
    at("17:00")
    db.statusRules.evaluate()
    assert.strictEqual(me().custom?.text, "Off work")
    assert.isTrue(me().dnd)
    assert.strictEqual(me().presence, "dnd")
  })

  it("Do not disturb I turned on outlasts the rules until its end, or until I turn it off", () => {
    const { db, me, at } = fresh()
    const evening = rule({
      when: { _tag: "schedule", days: ALL, start: "17:00", end: "18:00" },
      set: { emoji: "🌙", text: "Off work", dnd: false, away: false },
    })
    at("16:30")
    db.statusRules.saveGroup(null, group([evening]))
    db.setStatus(null, true, Date.UTC(2026, 11, 21, 17, 30))
    at("17:01")
    db.statusRules.evaluate()
    assert.deepStrictEqual([me().custom?.text, me().dnd], ["Off work", true])
    at("17:31")
    db.statusRules.evaluate()
    assert.deepStrictEqual([me().custom?.text, me().dnd], ["Off work", false])
    db.setStatus(me().custom, true, null)
    at("18:01")
    db.statusRules.evaluate()
    assert.deepStrictEqual([me().custom, me().dnd], [null, true])
    db.setStatus(null, false)
    assert.isFalse(me().dnd)
  })

  it("with nothing matching, my status goes back to what I set with no rule active", () => {
    const { db, me, at } = fresh()
    at("08:00")
    db.setStatus({ emoji: "📚", text: "Reading" }, false)
    db.statusRules.saveGroup(null, group([rule()]))
    at("09:00")
    db.statusRules.evaluate()
    assert.strictEqual(me().custom?.text, "Working")
    at("17:00")
    db.statusRules.evaluate()
    assert.strictEqual(me().custom?.text, "Reading")
  })

  it("refuses duplicate rule ids, places that aren't mine and too many rules", () => {
    const { db } = fresh()
    const r = rule()
    db.statusRules.saveGroup(null, group([r]))
    refuses(() => db.statusRules.saveGroup(null, group([{ ...r }])), "Invalid")
    refuses(
      () => db.statusRules.saveGroup(null, group([rule({ when: { _tag: "place", placeId: "pl_x" as PlaceId } })])),
      "Invalid",
    )
    refuses(() => db.statusRules.saveGroup(null, group(Array.from({ length: 11 }, () => rule()))), "Invalid")
    // Saving the same group again keeps its own ids.
    const g = db.statusRules.state.groups[0]!
    db.statusRules.saveGroup(g.id, group([r], "Renamed"))
    assert.strictEqual(db.statusRules.state.groups[0]!.name, "Renamed")
  })

  it("reorder changes the winner; it needs every group once", () => {
    const { db } = fresh()
    const a = db.statusRules.saveGroup(null, group([rule()], "A")).groups[0]!
    const second = rule({ set: { emoji: "🏠", text: "Home", dnd: false, away: false } })
    const b = db.statusRules.saveGroup(null, group([second], "B")).groups[1]!
    assert.strictEqual(db.statusRules.active?.groupId, a.id)
    const s = db.statusRules.reorder([b.id, a.id])
    assert.strictEqual(s.active?.ruleId, second.id)
    refuses(() => db.statusRules.reorder([a.id]), "Invalid")
  })

  it("place events drive place rules; deleting the place turns its rules off", () => {
    const { db, me } = fresh()
    const office = db.statusRules.savePlace(null, { name: "Office", emoji: "🏢", radius: 200 })
    const onSite = rule({
      when: { _tag: "place", placeId: office.id },
      set: { emoji: "🏢", text: "On site", dnd: false, away: false },
    })
    db.statusRules.saveGroup(null, group([onSite]))
    assert.isNull(db.statusRules.active)
    db.statusRules.placeEvent(office.id, "arrived", Date.UTC(2026, 11, 21, 9, 50), "dev1")
    assert.strictEqual(me().custom?.text, "On site")
    assert.deepStrictEqual(db.statusRules.state.inside, [office.id])
    // An older event from another phone doesn't win over the newer one.
    db.statusRules.placeEvent(office.id, "left", Date.UTC(2026, 11, 21, 9, 0), "dev2")
    assert.strictEqual(db.statusRules.state.active?.ruleId, onSite.id)
    const s = db.statusRules.deletePlace(office.id)
    assert.isFalse(s.groups[0]!.rules[0]!.enabled)
    assert.isNull(s.active)
  })

  it("pause freezes my status, and the rules come back when it ends", () => {
    const { db, me, at } = fresh()
    const work = rule()
    const evening = rule({
      when: { _tag: "schedule", days: ALL, start: "17:00", end: "09:00" },
      set: { emoji: "🌙", text: "Off work", dnd: true, away: false },
    })
    db.statusRules.saveGroup(null, group([work, evening]))
    at("16:30")
    const s = db.statusRules.pause(Date.UTC(2026, 11, 21, 16, 30) + H)
    assert.isNotNull(s.pausedUntil)
    assert.isNull(s.active)
    at("17:10")
    db.statusRules.evaluate()
    assert.strictEqual(me().custom?.text, "Working")
    at("17:31")
    db.statusRules.evaluate()
    assert.isNull(db.statusRules.state.pausedUntil)
    assert.strictEqual(me().custom?.text, "Off work")
  })
})
