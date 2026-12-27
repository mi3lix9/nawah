import { it } from "@effect/vitest"
import type { CustomStatus, PersonId, PlaceId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { between, group, MIN, rule } from "../../test/statusRules.ts"
import { eventually, flush, listen, person, TestApp } from "../../test/support.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { PeopleService } from "../people/PeopleService.ts"
import { Presence } from "../presence/Presence.ts"
import { StatusRulesService } from "./StatusRulesService.ts"
import { wakeDue } from "./StatusRulesSweeper.ts"

const statusOf = (id: PersonId) =>
  Effect.gen(function* () {
    const people = yield* PeopleService
    return (yield* people.withStatus([id], id))[0]!.status
  })

const nowMs = Effect.clockWith((c) => c.currentTimeMillis)

/** The start of the current minute: schedule windows in these tests are laid out from it. */
const base = Effect.map(nowMs, (t) => Math.floor(t / MIN) * MIN)

/**
 * Moves the test clock to an absolute time. An entity left alone for 10 minutes goes to sleep; the singleton sweeper
 * would wake it within 30 s, which the frozen clock can't wait for, so a round runs here.
 */
const advanceTo = (at: number) =>
  Effect.flatMap(nowMs, (t) => TestClock.adjust(Math.max(0, at - t))).pipe(Effect.andThen(wakeDue()))

/** Waits (in real time) until the person's stored status shows `custom` text and `dnd`. */
const settledTo = (id: PersonId, text: string | null, dnd = false) =>
  Effect.gen(function* () {
    const s = yield* eventually(statusOf(id), (s) => (s.custom?.text ?? null) === text && s.dnd === dnd)
    if ((s.custom?.text ?? null) !== text || s.dnd !== dnd) {
      const sql = yield* SqlClient.SqlClient
      const rows = yield* sql`SELECT * FROM person_rules WHERE person_id = ${id}`
      throw new Error(`wanted ${text}/${dnd}, got ${JSON.stringify(s)} at ${yield* nowMs}, row ${JSON.stringify(rows)}`)
    }
    return s
  })

const hand = (text: string, extra: Partial<CustomStatus> = {}): CustomStatus => ({ emoji: "🎧", text, ...extra })

it.layer(TestApp, { timeout: 120_000 })("status rules on the Presence entity", (it) => {
  it.effect("a schedule rule sets the status when its window starts and clears it when it ends", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      const b = yield* base
      yield* rules.saveGroup(
        ann.id,
        null,
        group([
          rule("sr_off", {
            when: between(b + 10 * MIN, b + 30 * MIN),
            set: { emoji: "🌙", text: "Off work", dnd: true, away: false },
          }),
        ]),
      )
      expect(yield* statusOf(ann.id)).toMatchObject({ custom: null, dnd: false })

      yield* advanceTo(b + 11 * MIN)
      const on = yield* settledTo(ann.id, "Off work", true)
      expect(on).toMatchObject({ custom: { emoji: "🌙", text: "Off work" }, dnd: true })
      expect((yield* rules.get(ann.id)).active).toMatchObject({ ruleId: "sr_off", since: b + 10 * MIN })

      yield* advanceTo(b + 31 * MIN)
      expect(yield* settledTo(ann.id, null)).toMatchObject({ custom: null, dnd: false })
      expect((yield* rules.get(ann.id)).active).toBeNull()
    }),
  )

  it.effect("others see the status, never the rule behind it; only I hear about the active rule", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const conversations = yield* ConversationService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      yield* conversations.openChat(ann.id, ben.id)
      const annSees = yield* listen(ann.id)
      const benSees = yield* listen(ben.id)
      const b = yield* base
      yield* rules.saveGroup(
        ann.id,
        null,
        group([
          rule("sr_gym", {
            when: between(b + 5 * MIN, b + 20 * MIN),
            set: { emoji: "💪", text: "At the gym", dnd: false, away: false },
          }),
        ]),
      )
      yield* advanceTo(b + 6 * MIN)
      yield* settledTo(ann.id, "At the gym")
      // The event follows the stored status by a few queries (who should hear it).
      yield* eventually(
        Effect.sync(() => benSees.filter((e) => e._tag === "PresenceChanged").length),
        (n) => n > 0,
      )
      yield* flush

      const heard = benSees.flatMap((e) => (e._tag === "PresenceChanged" ? [e] : []))
      expect(heard.at(-1)).toMatchObject({ memberId: ann.id, custom: { emoji: "💪", text: "At the gym" } })
      expect(benSees.some((e) => e._tag === "StatusRulesChanged")).toBe(false)
      expect(JSON.stringify(benSees)).not.toContain("sr_gym")
      expect(JSON.stringify(yield* statusOf(ann.id))).not.toContain("sr_gym")

      // Ann's own devices hear the active rule change.
      const mine = annSees.flatMap((e) => (e._tag === "StatusRulesChanged" ? [e.state.active?.ruleId ?? null] : []))
      expect(mine).toContain("sr_gym")
    }),
  )

  it.effect("a manual status with no end holds until the winning rule changes, then the rule takes over", () =>
    Effect.gen(function* () {
      const presence = yield* Presence.client
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      const b = yield* base
      yield* rules.saveGroup(
        ann.id,
        null,
        group([
          rule("sr_lunch", {
            when: between(b + 10 * MIN, b + 30 * MIN),
            set: { emoji: "☕", text: "Lunch", dnd: false, away: false },
          }),
        ]),
      )
      // Set while no rule is active: it holds against "no rule" until Lunch starts.
      yield* presence(ann.id).SetStatus({ custom: hand("In a meeting"), dnd: true })
      yield* advanceTo(b + 5 * MIN)
      expect(yield* settledTo(ann.id, "In a meeting", true)).toMatchObject({ dnd: true })
      yield* advanceTo(b + 11 * MIN)
      // The text gives way; Do not disturb, turned on by hand, stays until it is turned off.
      expect(yield* settledTo(ann.id, "Lunch", true)).toMatchObject({ dnd: true, dndUntil: null })

      // Set while Lunch is active: it holds while Lunch lasts and goes when Lunch ends.
      yield* presence(ann.id).SetStatus({ custom: hand("Quick call"), dnd: false })
      yield* advanceTo(b + 25 * MIN)
      yield* settledTo(ann.id, "Quick call")
      yield* advanceTo(b + 31 * MIN)
      expect(yield* settledTo(ann.id, null)).toMatchObject({ custom: null, dnd: false })

      // The manual status handed back is gone from the database too, so a restart can't bring it back.
      const sql = yield* SqlClient.SqlClient
      const [row] = yield* sql<{ hasManual: boolean }>`SELECT has_manual FROM person_rules WHERE person_id = ${ann.id}`
      expect(row!.hasManual).toBe(false)
    }),
  )

  it.effect(
    "Do not disturb turned on for a time outlasts every rule that starts and ends in it, then the rules go on",
    () =>
      Effect.gen(function* () {
        const presence = yield* Presence.client
        const rules = yield* StatusRulesService
        const ann = yield* person("ann")
        const b = yield* base
        yield* rules.saveGroup(
          ann.id,
          null,
          group([
            rule("sr_work", {
              when: between(b + 5 * MIN, b + 15 * MIN),
              set: { emoji: "💼", text: "Work", dnd: false, away: false },
            }),
            rule("sr_lunch", {
              when: between(b + 25 * MIN, b + 60 * MIN),
              set: { emoji: "☕", text: "Lunch", dnd: false, away: false },
            }),
          ]),
        )
        const until = b + 40 * MIN
        yield* presence(ann.id).SetStatus({ custom: null, dnd: true, dndUntil: until as never })
        yield* advanceTo(b + 6 * MIN)
        expect(yield* settledTo(ann.id, "Work", true)).toMatchObject({ dndUntil: until })
        yield* advanceTo(b + 16 * MIN)
        expect(yield* settledTo(ann.id, null, true)).toMatchObject({ dndUntil: until })
        yield* advanceTo(b + 26 * MIN)
        expect(yield* settledTo(ann.id, "Lunch", true)).toMatchObject({ dndUntil: until })
        yield* advanceTo(b + 41 * MIN)
        expect(yield* settledTo(ann.id, "Lunch")).toMatchObject({ dnd: false, dndUntil: null })
      }),
  )

  it.effect("a rule's own Do not disturb ends with the rule, also when I only changed the text over it", () =>
    Effect.gen(function* () {
      const presence = yield* Presence.client
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      const b = yield* base
      const focus = rule("sr_focus", {
        when: between(b, b + 20 * MIN),
        set: { emoji: "🎯", text: "Focus", dnd: true, away: false },
      })
      yield* rules.saveGroup(ann.id, null, group([focus]))
      yield* settledTo(ann.id, "Focus", true)
      yield* presence(ann.id).SetStatus({ custom: hand("Writing"), dnd: true })
      yield* advanceTo(b + 21 * MIN)
      yield* settledTo(ann.id, null)
    }),
  )

  it.effect("the same Do not disturb, kept on by hand with an end, stays after the rule, and through a pause", () =>
    Effect.gen(function* () {
      const presence = yield* Presence.client
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      const b = yield* base
      const focus = rule("sr_focus", {
        when: between(b, b + 20 * MIN),
        set: { emoji: "🎯", text: "Focus", dnd: true, away: false },
      })
      yield* rules.saveGroup(ann.id, null, group([focus]))
      yield* settledTo(ann.id, "Focus", true)
      const until = b + 50 * MIN
      yield* presence(ann.id).SetStatus({ custom: { emoji: "🎯", text: "Focus" }, dnd: true, dndUntil: until as never })
      yield* advanceTo(b + 21 * MIN)
      expect(yield* settledTo(ann.id, null, true)).toMatchObject({ dndUntil: until })
      yield* rules.pause(ann.id, b + 30 * MIN)
      yield* advanceTo(b + 31 * MIN)
      expect(yield* settledTo(ann.id, null, true)).toMatchObject({ dndUntil: until })
      yield* advanceTo(b + 51 * MIN)
      yield* settledTo(ann.id, null)
    }),
  )

  it.effect("a manual status with a clear-after time holds until then, even over a rule that starts", () =>
    Effect.gen(function* () {
      const presence = yield* Presence.client
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      const b = yield* base
      yield* rules.saveGroup(
        ann.id,
        null,
        group([
          rule("sr_work", {
            when: between(b + 10 * MIN, b + 40 * MIN),
            set: { emoji: "🏠", text: "Working remotely", dnd: false, away: false },
          }),
        ]),
      )
      yield* presence(ann.id).SetStatus({ custom: hand("Pizza", { until: b + 20 * MIN }), dnd: false })
      yield* advanceTo(b + 15 * MIN)
      // The rule started at +10, but the status I set still holds.
      expect(yield* settledTo(ann.id, "Pizza")).toMatchObject({ custom: { text: "Pizza" } })
      yield* advanceTo(b + 21 * MIN)
      expect(yield* settledTo(ann.id, "Working remotely")).toMatchObject({ dnd: false })
    }),
  )

  it.effect("pause freezes the status as it is; the rules come back when it ends", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      const b = yield* base
      yield* rules.saveGroup(
        ann.id,
        null,
        group([
          rule("sr_focus", {
            when: between(b + 5 * MIN, b + 30 * MIN),
            set: { emoji: "🎯", text: "Focus", dnd: true, away: false },
          }),
        ]),
      )
      yield* advanceTo(b + 10 * MIN)
      yield* settledTo(ann.id, "Focus", true)

      const paused = yield* rules.pause(ann.id, b + 40 * MIN)
      expect(paused.pausedUntil).toBe(b + 40 * MIN)
      expect(paused.active).toBeNull()
      // Focus is over at +30, but the pause keeps what I had.
      yield* advanceTo(b + 35 * MIN)
      expect(yield* settledTo(ann.id, "Focus", true)).toMatchObject({ dnd: true })
      // The pause ends with no rule running: what it froze goes too.
      yield* advanceTo(b + 41 * MIN)
      expect(yield* settledTo(ann.id, null)).toMatchObject({ custom: null, dnd: false })
      expect((yield* rules.get(ann.id)).pausedUntil).toBeNull()
    }),
  )

  it.effect("resuming early hands the status back to the rules at once", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      const b = yield* base
      yield* rules.saveGroup(
        ann.id,
        null,
        group([
          rule("sr_a", {
            when: between(b - 60 * MIN, b + 20 * MIN),
            set: { emoji: "📚", text: "Class", dnd: false, away: false },
          }),
        ]),
      )
      yield* settledTo(ann.id, "Class")
      yield* rules.pause(ann.id, b + 8 * 60 * MIN)
      yield* advanceTo(b + 25 * MIN) // the rule's window is over, the status is frozen
      yield* settledTo(ann.id, "Class")
      yield* rules.pause(ann.id, null)
      expect(yield* settledTo(ann.id, null)).toMatchObject({ custom: null })
    }),
  )

  it.effect("the away flag shows an online person as away, and never turns offline into away", () =>
    Effect.gen(function* () {
      const presence = yield* Presence.client
      const rules = yield* StatusRulesService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const b = yield* base
      const away = group([
        rule("sr_away", { when: between(b - 30 * MIN, b + 30 * MIN), set: { text: "Lunch", dnd: false, away: true } }),
      ])
      yield* rules.saveGroup(ann.id, null, away)
      yield* rules.saveGroup(ben.id, null, group([{ ...away.rules[0]!, id: "sr_away" as never }]))
      yield* presence(ann.id).Heartbeat({ clientId: "tab", idle: false })
      expect((yield* statusOf(ann.id)).presence).toBe("away")
      expect((yield* statusOf(ben.id)).presence).toBe("offline")
    }),
  )

  it.effect("a place rule wins while I'm inside, and a signal 13 hours old is ignored", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      const office = yield* rules.savePlace(ann.id, null, { name: "Office", emoji: "🏢", radius: 200 })
      yield* rules.saveGroup(
        ann.id,
        null,
        group([
          rule("sr_office", {
            when: { _tag: "place", placeId: office.id as PlaceId },
            set: { emoji: "🏢", text: "On site", dnd: false, away: false },
          }),
        ]),
      )
      const t = yield* nowMs

      yield* rules.placeEvent(ann.id, office.id, "arrived", t - 13 * 60 * MIN, "phone")
      expect(yield* statusOf(ann.id)).toMatchObject({ custom: null })

      yield* rules.placeEvent(ann.id, office.id, "arrived", t, "phone")
      expect(yield* settledTo(ann.id, "On site")).toMatchObject({ custom: { emoji: "🏢" } })
      expect((yield* rules.get(ann.id)).active).toMatchObject({ ruleId: "sr_office" })

      yield* rules.placeEvent(ann.id, office.id, "left", t + 1, "phone")
      expect(yield* settledTo(ann.id, null)).toMatchObject({ custom: null })

      // A phone that went dark: the arrival stops counting 12 hours on, with nobody to tell the entity.
      yield* rules.placeEvent(ann.id, office.id, "arrived", t + 2, "phone")
      yield* settledTo(ann.id, "On site")
      yield* advanceTo(t + 12 * 60 * MIN + 10 * 1000)
      expect(yield* settledTo(ann.id, null)).toMatchObject({ custom: null })
    }),
  )

  it.effect("the sweeper wakes a sleeping entity whose next change has passed, and the row moves on", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const ann = yield* person("ann")
      const b = yield* base
      // Written behind the entity's back, as if it had been passivated when the rule began.
      const rules = JSON.stringify([
        rule("sr_dawn", {
          when: between(b - 10 * MIN, b + 50 * MIN),
          set: { emoji: "🌅", text: "Dawn", dnd: true, away: false },
        }),
      ])
      yield* sql`
        INSERT INTO status_rule_groups (id, person_id, position, name, emoji, enabled, rules, updated_at)
        VALUES ('sg_sweep', ${ann.id}, 0, 'Dawn', '🌅', true, ${rules}::jsonb, 0)`
      yield* sql`INSERT INTO person_rules (person_id, next_change_at) VALUES (${ann.id}, ${b - 5 * MIN})`
      expect(yield* statusOf(ann.id)).toMatchObject({ custom: null, dnd: false })

      expect(yield* wakeDue()).toBeGreaterThanOrEqual(1)
      expect(yield* settledTo(ann.id, "Dawn", true)).toMatchObject({ dnd: true })
      const [row] = yield* eventually(
        sql<{ nextChangeAt: number | null }>`SELECT next_change_at FROM person_rules WHERE person_id = ${ann.id}`,
        (r) => r[0]?.nextChangeAt === b + 50 * MIN,
      )
      expect(row!.nextChangeAt).toBe(b + 50 * MIN)
      // Nothing is due any more for her, so the next round leaves her alone.
      yield* wakeDue()
      const [still] = yield* sql<{ n: number }>`
        SELECT count(*)::int AS n FROM person_rules WHERE person_id = ${ann.id} AND next_change_at <= ${yield* nowMs}`
      expect(still!.n).toBe(0)
    }),
  )

  it.effect("PresenceChanged goes out once per real change, not once per evaluation", () =>
    Effect.gen(function* () {
      const presence = yield* Presence.client
      const rules = yield* StatusRulesService
      const conversations = yield* ConversationService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      yield* conversations.openChat(ann.id, ben.id)
      const benSees = yield* listen(ben.id)
      const b = yield* base
      yield* rules.saveGroup(
        ann.id,
        null,
        group([
          rule("sr_x", { when: between(b - 5 * MIN, b + 20 * MIN), set: { text: "X", dnd: false, away: false } }),
        ]),
      )
      yield* settledTo(ann.id, "X")
      yield* presence(ann.id).RulesChanged({ freezeUntil: null, quiet: true })
      yield* presence(ann.id).RulesChanged({ freezeUntil: null, quiet: false })
      yield* presence(ann.id).Heartbeat({ clientId: "tab", idle: false })
      yield* presence(ann.id).Heartbeat({ clientId: "tab", idle: false })
      yield* flush
      const changes = benSees.flatMap((e) =>
        e._tag === "PresenceChanged" ? [[e.presence, e.custom?.text ?? null]] : [],
      )
      // "X" appeared once, then online once.
      expect(changes).toEqual([
        ["offline", "X"],
        ["online", "X"],
      ])
    }),
  )
})
