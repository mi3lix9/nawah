import { it } from "@effect/vitest"
import type { PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { group, MIN, rule } from "../../test/statusRules.ts"
import { eventually, flush, listen, person, TestApp } from "../../test/support.ts"
import { ContactsService } from "../people/ContactsService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { PeopleService } from "../people/PeopleService.ts"
import { StatusRulesService } from "../status-rules/StatusRulesService.ts"
import { wakeDue } from "../status-rules/StatusRulesSweeper.ts"
import { Presence } from "./Presence.ts"

const nowMs = Effect.clockWith((c) => c.currentTimeMillis)
const statusOf = (id: PersonId, viewer: PersonId = id) =>
  Effect.flatMap(PeopleService, (p) => p.withStatus([id], viewer)).pipe(Effect.map((r) => r[0]!.status))
const setStatus = (id: PersonId, payload: { custom?: { text: string }; dnd: boolean; dndUntil?: number | null }) =>
  Effect.flatMap(Presence.client, (client) => client(id).SetStatus({ custom: null, ...payload }))
const pass = (ms: number) => TestClock.adjust(ms).pipe(Effect.andThen(wakeDue()))

it.layer(TestApp, { timeout: 120_000 })("Do not disturb until a time", (it) => {
  it.effect("the server ends it, keeps my status text, and only I see the time", () =>
    Effect.gen(function* () {
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      yield* (yield* ContactsService).add(ann.id, ben.id, null)
      yield* (yield* ConversationService).openChat(ben.id, ann.id)
      const [annSees, benSees] = [yield* listen(ann.id), yield* listen(ben.id)]
      const until = (yield* nowMs) + 5 * MIN
      expect(yield* setStatus(ann.id, { custom: { text: "Deep work" }, dnd: true, dndUntil: until })).toMatchObject({
        dnd: true,
        dndUntil: until,
      })
      expect(yield* statusOf(ann.id)).toMatchObject({ dnd: true, dndUntil: until })
      expect(yield* statusOf(ann.id, ben.id)).toMatchObject({ dnd: true, dndUntil: null })
      yield* flush
      const until_ = (seen: typeof annSees) => seen.flatMap((e) => (e._tag === "PresenceChanged" ? [e.dndUntil] : []))
      expect(until_(annSees)).toEqual([until])
      expect(until_(benSees)).toEqual([null])
      yield* pass(6 * MIN)
      const after = yield* eventually(statusOf(ann.id), (s) => !s.dnd)
      expect(after).toMatchObject({ dnd: false, dndUntil: null, custom: { text: "Deep work" } })
    }),
  )

  it.effect("an older app's status change keeps the end; null takes it away", () =>
    Effect.gen(function* () {
      const ann = yield* person("ann")
      const until = (yield* nowMs) + 5 * MIN
      yield* setStatus(ann.id, { dnd: true, dndUntil: until })
      expect(yield* setStatus(ann.id, { custom: { text: "x" }, dnd: true })).toMatchObject({ dndUntil: until })
      expect(yield* setStatus(ann.id, { dnd: true, dndUntil: null })).toMatchObject({ dnd: true, dndUntil: null })
      yield* setStatus(ann.id, { dnd: true, dndUntil: until })
      yield* setStatus(ann.id, { dnd: false })
      expect(yield* setStatus(ann.id, { dnd: true })).toMatchObject({ dnd: true, dndUntil: null })
    }),
  )

  it.effect("when it ends, the active status rule takes over", () =>
    Effect.gen(function* () {
      const rules = yield* StatusRulesService
      const ann = yield* person("ann")
      yield* rules.saveGroup(ann.id, null, group([rule("sr_all", { set: { text: "Work", dnd: false, away: false } })]))
      yield* setStatus(ann.id, { dnd: true, dndUntil: (yield* nowMs) + 5 * MIN })
      expect(yield* statusOf(ann.id)).toMatchObject({ dnd: true, custom: null })
      yield* pass(6 * MIN)
      const after = yield* eventually(statusOf(ann.id), (s) => s.custom !== null)
      expect(after).toMatchObject({ dnd: false, custom: { text: "Work" } })
    }),
  )
})
