import {
  Invalid,
  MAX_PLACES,
  MAX_RULE_GROUPS,
  MAX_RULES_PER_GROUP,
  NotFound,
  PAUSE_FOREVER,
  type PersonId,
  type Place,
  type PlaceDraft,
  type PlaceEventKind,
  type PlaceId,
  type StatusRule,
  type StatusRuleGroup,
  type StatusRuleGroupDraft,
  type StatusRuleGroupId,
  type StatusRulesState,
  type RuleTrigger,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { dieCluster } from "../cluster.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { Presence } from "../presence/Presence.ts"
import { newId, now } from "../util.ts"
import { activeAt, GROUP_COLUMNS, loadRulesData, stateOf, toGroup } from "./rulesData.ts"

const RULE_ID = /^sr_[A-Za-z0-9_-]{1,40}$/

/** The places a trigger points at. */
const placesOf = (when: RuleTrigger): ReadonlyArray<PlaceId> =>
  when._tag === "place" ? [when.placeId] : when._tag === "between" ? [when.fromPlaceId, when.toPlaceId] : []

/** Is `zone` an IANA zone name Intl knows? */
const knownZone = (zone: string): boolean => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** My status rules and places (specs/status-rules/SPEC.md). Every change tells my `Presence` entity and my sessions. */
export class StatusRulesService extends Context.Service<
  StatusRulesService,
  {
    get(me: PersonId): Effect.Effect<StatusRulesState>
    /** `id` null makes a new group at the end of the list. */
    saveGroup(
      me: PersonId,
      id: StatusRuleGroupId | null,
      draft: StatusRuleGroupDraft,
    ): Effect.Effect<StatusRulesState, Invalid | NotFound>
    deleteGroup(me: PersonId, id: StatusRuleGroupId): Effect.Effect<StatusRulesState, NotFound>
    /** `ids` is every group of mine, once each. */
    reorder(me: PersonId, ids: ReadonlyArray<StatusRuleGroupId>): Effect.Effect<StatusRulesState, Invalid>
    /** `until` null resumes. A pause freezes my status as it is. */
    pause(me: PersonId, until: number | null): Effect.Effect<StatusRulesState, Invalid>
    setTimeZone(me: PersonId, timeZone: string): Effect.Effect<void, Invalid>
    savePlace(me: PersonId, id: PlaceId | null, draft: PlaceDraft): Effect.Effect<Place, Invalid | NotFound>
    /** The rules that use the place are turned off. */
    deletePlace(me: PersonId, id: PlaceId): Effect.Effect<StatusRulesState, NotFound>
    /** What a phone saw: the newest report of a device wins; an older one is ignored. */
    placeEvent(
      me: PersonId,
      placeId: PlaceId,
      kind: PlaceEventKind,
      at: number,
      deviceId: string,
    ): Effect.Effect<void, NotFound>
  }
>()("@nawah/server/status-rules/StatusRulesService") {
  static readonly layer = Layer.effect(
    StatusRulesService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const events = yield* LiveEvents
      const presence = yield* Presence.client

      /** The state as it is in the database now, with the rules worked out by the engine. */
      const state = Effect.fnUntraced(function* (me: PersonId) {
        const data = yield* loadRulesData(sql, me)
        const t = yield* now
        return stateOf(data, activeAt(data, t), t)
      })

      /** Asks my Presence entity to read the rules again, then tells my sessions what they now say. */
      const changed = Effect.fnUntraced(function* (me: PersonId, freezeUntil: number | null = null) {
        yield* presence(me).RulesChanged({ freezeUntil, quiet: true }).pipe(dieCluster)
        const s = yield* state(me).pipe(Effect.orDie)
        yield* events.publish([me], { _tag: "StatusRulesChanged", state: s })
        return s
      })

      /** One person's changes run one at a time: the checks and the write see the same rules. */
      const locked = <A, E, R>(me: PersonId, body: Effect.Effect<A, E, R>) =>
        sql
          .withTransaction(Effect.andThen(sql`SELECT 1 FROM people WHERE id = ${me} FOR UPDATE`, body))
          .pipe(Effect.catchTag("SqlError", Effect.die))

      const get = Effect.fn("StatusRulesService.get")(function* (me: PersonId) {
        return yield* state(me)
      }, Effect.orDie)

      const myPlaceIds = (me: PersonId) =>
        sql<{ id: string }>`SELECT id FROM status_places WHERE person_id = ${me}`.pipe(
          Effect.map((rows) => new Set(rows.map((r) => r.id))),
        )

      const checkRules = Effect.fnUntraced(function* (
        me: PersonId,
        rules: ReadonlyArray<StatusRule>,
        /** The group being replaced: its own rule ids are free to be used again. */
        groupId: string | null,
      ) {
        if (rules.length === 0 || rules.length > MAX_RULES_PER_GROUP)
          return yield* new Invalid({ message: `A group holds 1 to ${MAX_RULES_PER_GROUP} rules` })
        const seen = new Set<string>()
        for (const r of rules) {
          if (!RULE_ID.test(r.id)) return yield* new Invalid({ message: "That rule id isn't valid" })
          if (seen.has(r.id)) return yield* new Invalid({ message: "A rule id is used twice" })
          seen.add(r.id)
        }
        const others = yield* sql<{ rules: string }>`
          SELECT rules::text AS rules FROM status_rule_groups WHERE person_id = ${me} AND id <> ${groupId ?? ""}`
        for (const row of others)
          for (const r of JSON.parse(row.rules) as ReadonlyArray<{ id: string }>)
            if (seen.has(r.id)) return yield* new Invalid({ message: "A rule id is already used by another group" })
        const mine = yield* myPlaceIds(me)
        for (const r of rules)
          if (placesOf(r.when).some((p) => !mine.has(p)))
            return yield* new Invalid({ message: "A rule uses a place that isn't yours" })
      })

      const saveGroup = Effect.fn("StatusRulesService.saveGroup")(function* (
        me: PersonId,
        id: StatusRuleGroupId | null,
        draft: StatusRuleGroupDraft,
      ) {
        yield* locked(
          me,
          Effect.gen(function* () {
            const t = yield* now
            const rules = JSON.stringify(draft.rules)
            if (id === null) {
              const [{ n, top } = { n: 0, top: -1 }] = yield* sql<{ n: number; top: number }>`
                SELECT count(*)::int AS n, COALESCE(max(position), -1)::int AS top
                FROM status_rule_groups WHERE person_id = ${me}`
              if (n >= MAX_RULE_GROUPS)
                return yield* new Invalid({ message: `You can have at most ${MAX_RULE_GROUPS} rule groups` })
              yield* checkRules(me, draft.rules, null)
              yield* sql`
                INSERT INTO status_rule_groups (id, person_id, position, name, emoji, preset_id, enabled, rules, updated_at)
                VALUES (${newId("sg")}, ${me}, ${top + 1}, ${draft.name}, ${draft.emoji}, ${draft.presetId},
                  ${draft.enabled}, ${rules}::jsonb, ${t})`
              return
            }
            const [mine] = yield* sql<{ id: string }>`
              SELECT id FROM status_rule_groups WHERE id = ${id} AND person_id = ${me}`
            if (!mine) return yield* new NotFound({ what: "status rule group", id })
            yield* checkRules(me, draft.rules, id)
            yield* sql`
              UPDATE status_rule_groups SET name = ${draft.name}, emoji = ${draft.emoji}, preset_id = ${draft.presetId},
                enabled = ${draft.enabled}, rules = ${rules}::jsonb, updated_at = ${t}
              WHERE id = ${id}`
          }),
        )
        return yield* changed(me)
      })

      const deleteGroup = Effect.fn("StatusRulesService.deleteGroup")(function* (me: PersonId, id: StatusRuleGroupId) {
        yield* locked(
          me,
          Effect.gen(function* () {
            const gone = yield* sql`DELETE FROM status_rule_groups WHERE id = ${id} AND person_id = ${me} RETURNING id`
            if (gone.length === 0) return yield* new NotFound({ what: "status rule group", id })
          }),
        )
        return yield* changed(me)
      })

      const reorder = Effect.fn("StatusRulesService.reorder")(function* (
        me: PersonId,
        ids: ReadonlyArray<StatusRuleGroupId>,
      ) {
        yield* locked(
          me,
          Effect.gen(function* () {
            const mine = (yield* sql<{ id: string }>`SELECT id FROM status_rule_groups WHERE person_id = ${me}`).map(
              (r) => r.id,
            )
            if (new Set(ids).size !== ids.length || ids.length !== mine.length || ids.some((i) => !mine.includes(i)))
              return yield* new Invalid({ message: "List every rule group exactly once" })
            yield* Effect.forEach(
              ids,
              (id, position) => sql`UPDATE status_rule_groups SET position = ${position} WHERE id = ${id}`,
              { discard: true },
            )
          }),
        )
        return yield* changed(me)
      })

      const pause = Effect.fn("StatusRulesService.pause")(function* (me: PersonId, until: number | null) {
        if (until !== null && until !== PAUSE_FOREVER && !(until > (yield* now)))
          return yield* new Invalid({ message: "Pause until a time in the future" })
        // A pause: my Presence entity freezes my status as the rules last set it, then stores the pause itself.
        if (until !== null) return yield* changed(me, until)
        yield* sql`
          INSERT INTO person_rules (person_id, paused_until) VALUES (${me}, NULL)
          ON CONFLICT (person_id) DO UPDATE SET paused_until = NULL`.pipe(Effect.orDie)
        return yield* changed(me)
      })

      const setTimeZone = Effect.fn("StatusRulesService.setTimeZone")(function* (me: PersonId, timeZone: string) {
        if (!knownZone(timeZone)) return yield* new Invalid({ message: "That isn't a time zone" })
        const [before] = yield* sql<{ timeZone: string | null }>`
          SELECT time_zone FROM person_rules WHERE person_id = ${me}`.pipe(Effect.orDie)
        if (before?.timeZone === timeZone) return
        yield* sql`
          INSERT INTO person_rules (person_id, time_zone) VALUES (${me}, ${timeZone})
          ON CONFLICT (person_id) DO UPDATE SET time_zone = EXCLUDED.time_zone`.pipe(Effect.orDie)
        yield* changed(me)
      })

      const savePlace = Effect.fn("StatusRulesService.savePlace")(function* (
        me: PersonId,
        id: PlaceId | null,
        draft: PlaceDraft,
      ) {
        const placeId = yield* locked(
          me,
          Effect.gen(function* () {
            if (id === null) {
              const [{ n, top } = { n: 0, top: -1 }] = yield* sql<{ n: number; top: number }>`
                SELECT count(*)::int AS n, COALESCE(max(position), -1)::int AS top
                FROM status_places WHERE person_id = ${me}`
              if (n >= MAX_PLACES) return yield* new Invalid({ message: `You can have at most ${MAX_PLACES} places` })
              const created = newId("pl") as PlaceId
              yield* sql`
                INSERT INTO status_places (id, person_id, position, name, emoji, radius_m, created_at)
                VALUES (${created}, ${me}, ${top + 1}, ${draft.name}, ${draft.emoji}, ${draft.radius}, ${yield* now})`
              return created
            }
            const updated = yield* sql`
              UPDATE status_places SET name = ${draft.name}, emoji = ${draft.emoji}, radius_m = ${draft.radius}
              WHERE id = ${id} AND person_id = ${me} RETURNING id`
            if (updated.length === 0) return yield* new NotFound({ what: "place", id })
            return id
          }),
        )
        yield* changed(me)
        return { id: placeId, ...draft } satisfies Place
      })

      const deletePlace = Effect.fn("StatusRulesService.deletePlace")(function* (me: PersonId, id: PlaceId) {
        yield* locked(
          me,
          Effect.gen(function* () {
            const gone = yield* sql`DELETE FROM status_places WHERE id = ${id} AND person_id = ${me} RETURNING id`
            if (gone.length === 0) return yield* new NotFound({ what: "place", id })
            // A rule that waits for a place that is gone can't ever match: it is turned off, not removed.
            const rows = yield* sql<Parameters<typeof toGroup>[0]>`
              SELECT ${sql.unsafe(GROUP_COLUMNS)} FROM status_rule_groups WHERE person_id = ${me}`
            const t = yield* now
            for (const row of rows) {
              const group: StatusRuleGroup = toGroup(row)
              if (!group.rules.some((r) => r.enabled && placesOf(r.when).includes(id))) continue
              const rules = group.rules.map((r) => (placesOf(r.when).includes(id) ? { ...r, enabled: false } : r))
              yield* sql`
                UPDATE status_rule_groups SET rules = ${JSON.stringify(rules)}::jsonb, updated_at = ${t}
                WHERE id = ${group.id}`
            }
          }),
        )
        return yield* changed(me)
      })

      const placeEvent = Effect.fn("StatusRulesService.placeEvent")(function* (
        me: PersonId,
        placeId: PlaceId,
        kind: PlaceEventKind,
        at: number,
        deviceId: string,
      ) {
        const [place] = yield* sql<{ id: string }>`
          SELECT id FROM status_places WHERE id = ${placeId} AND person_id = ${me}`.pipe(Effect.orDie)
        if (!place) return yield* new NotFound({ what: "place", id: placeId })
        // A phone's clock can run ahead; a report from the future would outlive the real ones.
        const when = Math.min(at, yield* now)
        const stored = yield* sql`
          INSERT INTO person_place_state (person_id, place_id, device_id, inside, at)
          VALUES (${me}, ${placeId}, ${deviceId}, ${kind === "arrived"}, ${when})
          ON CONFLICT (person_id, place_id, device_id) DO UPDATE SET inside = EXCLUDED.inside, at = EXCLUDED.at
          WHERE person_place_state.at <= EXCLUDED.at
          RETURNING place_id`.pipe(Effect.orDie)
        // An older report than the one kept changes nothing.
        if (stored.length > 0) yield* changed(me)
      })

      return StatusRulesService.of({
        get,
        saveGroup,
        deleteGroup,
        reorder,
        pause,
        setTimeZone,
        savePlace,
        deletePlace,
        placeEvent,
      })
    }),
  )
}
