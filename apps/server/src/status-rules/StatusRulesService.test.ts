import { it } from "@effect/vitest"
import {
  MAX_PLACES,
  MAX_RULE_GROUPS,
  MAX_RULES_PER_GROUP,
  PAUSE_FOREVER,
  type PlaceId,
  type StatusRuleGroupId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { group, rule } from "../../test/statusRules.ts"
import { flush, listen, person, TestApp } from "../../test/support.ts"
import { StatusRulesService } from "./StatusRulesService.ts"

const tag = <A, E extends { _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.flip(self).pipe(Effect.map((e) => e._tag))

const place = { name: "Office", emoji: "🏢", radius: 200 as const }

it.layer(TestApp, { timeout: 120_000 })("StatusRulesService", (it) => {
  it.effect("starts empty; a new group goes at the end and a save replaces its rules as a whole", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      expect(yield* rules.get(ann.id)).toEqual({
        groups: [],
        places: [],
        pausedUntil: null,
        timeZone: null,
        active: null,
        nextChangeAt: null,
        inside: [],
      })

      yield* rules.saveGroup(ann.id, null, group([rule("sr_a")], "First"))
      const two = yield* rules.saveGroup(ann.id, null, group([rule("sr_b")], "Second"))
      expect(two.groups.map((g) => g.name)).toEqual(["First", "Second"])
      expect(two.groups[0]!.id).toMatch(/^sg_/)

      const id = two.groups[0]!.id
      const next = yield* rules.saveGroup(
        ann.id,
        id,
        group([rule("sr_a", { name: "Renamed" }), rule("sr_c")], "First!"),
      )
      expect(next.groups.map((g) => [g.id, g.name, g.rules.map((r) => r.name)])).toEqual([
        [id, "First!", ["Renamed", "sr_c"]],
        [two.groups[1]!.id, "Second", ["sr_b"]],
      ])
      expect(yield* rules.get(ann.id)).toEqual(next)
    }),
  )

  it.effect("groups that aren't mine are NotFound; deleting removes them", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const mine = (yield* rules.saveGroup(ann.id, null, group([rule("sr_a")]))).groups[0]!.id
      expect(yield* tag(rules.saveGroup(ben.id, mine, group([rule("sr_x")])))).toBe("NotFound")
      expect(yield* tag(rules.deleteGroup(ben.id, mine))).toBe("NotFound")
      expect(yield* tag(rules.deleteGroup(ann.id, "sg_nope" as StatusRuleGroupId))).toBe("NotFound")
      expect((yield* rules.get(ann.id)).groups).toHaveLength(1)
      expect((yield* rules.deleteGroup(ann.id, mine)).groups).toEqual([])
    }),
  )

  it.effect("rule ids: well-formed, unique in the group and across my account", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      expect(yield* tag(rules.saveGroup(ann.id, null, group([rule("bad id")])))).toBe("Invalid")
      expect(yield* tag(rules.saveGroup(ann.id, null, group([rule("x_1")])))).toBe("Invalid")
      expect(yield* tag(rules.saveGroup(ann.id, null, group([rule("sr_" + "a".repeat(41))])))).toBe("Invalid")
      expect(yield* tag(rules.saveGroup(ann.id, null, group([rule("sr_a"), rule("sr_a")])))).toBe("Invalid")

      const saved = yield* rules.saveGroup(ann.id, null, group([rule("sr_a")]))
      // Another group of mine can't reuse it, but the group that owns it can keep it.
      expect(yield* tag(rules.saveGroup(ann.id, null, group([rule("sr_a")])))).toBe("Invalid")
      yield* rules.saveGroup(ann.id, saved.groups[0]!.id, group([rule("sr_a", { name: "Again" })]))
      // Somebody else's account is a different namespace.
      yield* rules.saveGroup(ben.id, null, group([rule("sr_a")]))
    }),
  )

  it.effect("limits: groups, rules per group, places", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      const many = Array.from({ length: MAX_RULES_PER_GROUP + 1 }, (_, i) => rule(`sr_m${i}`))
      expect(yield* tag(rules.saveGroup(ann.id, null, group(many)))).toBe("Invalid")
      expect(yield* tag(rules.saveGroup(ann.id, null, group([])))).toBe("Invalid")

      for (let i = 0; i < MAX_RULE_GROUPS; i++) yield* rules.saveGroup(ann.id, null, group([rule(`sr_g${i}`)]))
      expect(yield* tag(rules.saveGroup(ann.id, null, group([rule("sr_over")])))).toBe("Invalid")

      for (let i = 0; i < MAX_PLACES; i++) yield* rules.savePlace(ann.id, null, { ...place, name: `P${i}` })
      expect(yield* tag(rules.savePlace(ann.id, null, place))).toBe("Invalid")
    }),
  )

  it.effect("a rule may only use my own places", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const annOffice = yield* rules.savePlace(ann.id, null, place)
      const benHome = yield* rules.savePlace(ben.id, null, { ...place, name: "Home" })
      const at = (placeId: PlaceId) => rule("sr_p", { when: { _tag: "place", placeId } })
      expect(yield* tag(rules.saveGroup(ann.id, null, group([at(benHome.id)])))).toBe("Invalid")
      expect(yield* tag(rules.saveGroup(ann.id, null, group([at("pl_nope" as PlaceId)])))).toBe("Invalid")
      const between = rule("sr_b", {
        when: { _tag: "between", fromPlaceId: annOffice.id, toPlaceId: benHome.id, maxMinutes: 30 },
      })
      expect(yield* tag(rules.saveGroup(ann.id, null, group([between])))).toBe("Invalid")
      yield* rules.saveGroup(ann.id, null, group([at(annOffice.id)]))
    }),
  )

  it.effect("reorder wants every group once", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      yield* rules.saveGroup(ann.id, null, group([rule("sr_a")], "A"))
      yield* rules.saveGroup(ann.id, null, group([rule("sr_b")], "B"))
      const [a, b] = (yield* rules.get(ann.id)).groups.map((g) => g.id) as [StatusRuleGroupId, StatusRuleGroupId]
      expect(yield* tag(rules.reorder(ann.id, [a]))).toBe("Invalid")
      expect(yield* tag(rules.reorder(ann.id, [a, a]))).toBe("Invalid")
      expect(yield* tag(rules.reorder(ann.id, [a, "sg_x" as StatusRuleGroupId]))).toBe("Invalid")
      expect((yield* rules.reorder(ann.id, [b, a])).groups.map((g) => g.name)).toEqual(["B", "A"])
    }),
  )

  it.effect("places: create, rename, NotFound for someone else's; deleting one turns its rules off", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const office = yield* rules.savePlace(ann.id, null, place)
      expect(office).toMatchObject({ name: "Office", radius: 200 })
      expect(yield* tag(rules.savePlace(ben.id, office.id, place))).toBe("NotFound")
      const renamed = yield* rules.savePlace(ann.id, office.id, { ...place, name: "HQ", radius: 500 })
      expect(renamed).toEqual({ id: office.id, name: "HQ", emoji: "🏢", radius: 500 })
      expect((yield* rules.get(ann.id)).places).toEqual([renamed])

      const home = yield* rules.savePlace(ann.id, null, { ...place, name: "Home" })
      yield* rules.saveGroup(
        ann.id,
        null,
        group([
          rule("sr_office", { when: { _tag: "place", placeId: office.id } }),
          rule("sr_commute", {
            when: { _tag: "between", fromPlaceId: home.id, toPlaceId: office.id, maxMinutes: 60 },
          }),
          rule("sr_home", { when: { _tag: "place", placeId: home.id } }),
          rule("sr_always"),
        ]),
      )
      expect(yield* tag(rules.deletePlace(ben.id, office.id))).toBe("NotFound")
      const after = yield* rules.deletePlace(ann.id, office.id)
      expect(after.places.map((p) => p.name)).toEqual(["Home"])
      expect(after.groups[0]!.rules.map((r) => [r.id, r.enabled])).toEqual([
        ["sr_office", false],
        ["sr_commute", false],
        ["sr_home", true],
        ["sr_always", true],
      ])
    }),
  )

  it.effect("the time zone must be one Intl knows", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      expect(yield* tag(rules.setTimeZone(ann.id, "Mars/Olympus"))).toBe("Invalid")
      expect((yield* rules.get(ann.id)).timeZone).toBeNull()
      yield* rules.setTimeZone(ann.id, "Asia/Riyadh")
      expect((yield* rules.get(ann.id)).timeZone).toBe("Asia/Riyadh")
    }),
  )

  it.effect("place events: the newest report of a device wins, an older one is ignored", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const sql = yield* SqlClient.SqlClient
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const office = yield* rules.savePlace(ann.id, null, place)
      const t = yield* Effect.clockWith((c) => c.currentTimeMillis)

      expect(yield* tag(rules.placeEvent(ben.id, office.id, "arrived", t, "phone"))).toBe("NotFound")
      yield* rules.placeEvent(ann.id, office.id, "arrived", t - 1000, "phone")
      expect((yield* rules.get(ann.id)).inside).toEqual([office.id])
      yield* rules.placeEvent(ann.id, office.id, "left", t - 5000, "phone") // older than the stored one
      expect((yield* rules.get(ann.id)).inside).toEqual([office.id])
      yield* rules.placeEvent(ann.id, office.id, "left", t - 500, "phone")
      expect((yield* rules.get(ann.id)).inside).toEqual([])

      // Two devices: the newest report across them counts.
      yield* rules.placeEvent(ann.id, office.id, "arrived", t - 400, "tablet")
      expect((yield* rules.get(ann.id)).inside).toEqual([office.id])
      yield* rules.placeEvent(ann.id, office.id, "left", t - 300, "phone")
      expect((yield* rules.get(ann.id)).inside).toEqual([])

      // A phone whose clock runs ahead can't outlive the real reports.
      yield* rules.placeEvent(ann.id, office.id, "arrived", t + 10 * 3_600_000, "phone")
      const [row] = yield* sql<{ at: number }>`
        SELECT at FROM person_place_state WHERE person_id = ${ann.id} AND device_id = 'phone'`
      expect(row!.at).toBeLessThanOrEqual(t)
    }),
  )

  it.effect("no coordinates are stored: the place tables hold no position columns", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const cols = yield* sql<{ columnName: string }>`
        SELECT column_name FROM information_schema.columns
        WHERE table_name IN ('status_places', 'person_place_state', 'person_rules', 'status_rule_groups')`
      expect(cols.map((c) => c.columnName).filter((c) => /lat|lng|lon|coord|geo/.test(c))).toEqual([])
    }),
  )

  it.effect("pause: only a future time (or forever); null resumes", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      const t = yield* Effect.clockWith((c) => c.currentTimeMillis)
      expect(yield* tag(rules.pause(ann.id, t - 1))).toBe("Invalid")
      expect((yield* rules.pause(ann.id, t + 3_600_000)).pausedUntil).toBe(t + 3_600_000)
      expect((yield* rules.pause(ann.id, PAUSE_FOREVER)).pausedUntil).toBe(PAUSE_FOREVER)
      expect((yield* rules.pause(ann.id, null)).pausedUntil).toBeNull()
    }),
  )

  it.effect("every change reaches my own sessions as StatusRulesChanged, and nobody else's", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const annSees = yield* listen(ann.id)
      const benSees = yield* listen(ben.id)
      const state = yield* rules.saveGroup(ann.id, null, group([rule("sr_a")]))
      yield* flush
      const changes = annSees.flatMap((e) => (e._tag === "StatusRulesChanged" ? [e.state] : []))
      expect(changes).toHaveLength(1)
      expect(changes[0]).toEqual(state)
      expect(benSees.filter((e) => e._tag === "StatusRulesChanged")).toEqual([])
    }),
  )

  it.effect("the state names the active rule, which Status never does", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      const state = yield* rules.saveGroup(ann.id, null, group([rule("sr_always")]))
      expect(state.active).toMatchObject({ groupId: state.groups[0]!.id, ruleId: "sr_always" })
    }),
  )
})
