import {
  type ActiveRule,
  evaluateRules,
  insidePlaces,
  nextRulesChange,
  type Place,
  type PlaceId,
  type PlaceSignal,
  type RulesInput,
  StatusRule,
  type StatusRuleGroup,
  type StatusRuleGroupId,
  type StatusRulesState,
} from "@nawah/contracts"
import { Effect, Schema } from "effect"
import { SqlClient } from "effect/sql"

// What the status rules read from the database, shared by `StatusRulesService` and the `Presence` entity.

/** All of one person's rules, places and signals, as stored. */
export interface RulesData {
  readonly groups: ReadonlyArray<StatusRuleGroup>
  readonly places: ReadonlyArray<Place>
  /** The newest report per place across the person's devices (stale ones too: the engine ignores them). */
  readonly signals: ReadonlyMap<PlaceId, PlaceSignal>
  readonly pausedUntil: number | null
  readonly timeZone: string | null
}

const decodeRules = Schema.decodeUnknownSync(Schema.Array(StatusRule))

interface GroupRow {
  readonly id: string
  readonly name: string
  readonly emoji: string
  readonly presetId: string | null
  readonly enabled: boolean
  readonly rules: string
}

/** jsonb is read as text: the client's camelCase transform must not touch `_tag`. */
export const GROUP_COLUMNS = `id, name, emoji, preset_id, enabled, rules::text AS rules`

export const toGroup = (r: GroupRow): StatusRuleGroup => ({
  id: r.id as StatusRuleGroupId,
  name: r.name,
  emoji: r.emoji,
  presetId: r.presetId,
  enabled: r.enabled,
  rules: decodeRules(JSON.parse(r.rules)),
})

export const loadRulesData = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, me: string) {
  const [groups, places, signals, settings] = yield* Effect.all([
    sql<GroupRow>`
      SELECT ${sql.unsafe(GROUP_COLUMNS)} FROM status_rule_groups WHERE person_id = ${me} ORDER BY position, id`,
    sql<{ id: string; name: string; emoji: string; radiusM: number }>`
      SELECT id, name, emoji, radius_m FROM status_places WHERE person_id = ${me} ORDER BY position, id`,
    sql<{ placeId: string; inside: boolean; at: number }>`
      SELECT DISTINCT ON (place_id) place_id, inside, at FROM person_place_state
      WHERE person_id = ${me} ORDER BY place_id, at DESC`,
    sql<{ pausedUntil: number | null; timeZone: string | null }>`
      SELECT paused_until, time_zone FROM person_rules WHERE person_id = ${me}`,
  ])
  return {
    groups: groups.map(toGroup),
    places: places.map((p) => ({
      id: p.id as PlaceId,
      name: p.name,
      emoji: p.emoji,
      radius: p.radiusM as Place["radius"],
    })),
    signals: new Map(signals.map((s) => [s.placeId as PlaceId, { inside: s.inside, at: s.at }] as const)),
    pausedUntil: settings[0]?.pausedUntil ?? null,
    timeZone: settings[0]?.timeZone ?? null,
  } satisfies RulesData
})

export const inputOf = (data: RulesData, t: number): RulesInput => ({
  groups: data.groups,
  places: data.signals,
  now: t,
  timeZone: data.timeZone,
  pausedUntil: data.pausedUntil,
})

/** What the rules say at `t`. */
export const activeAt = (data: RulesData, t: number): ActiveRule | null => evaluateRules(inputOf(data, t))

/** The state I see, for `active` already worked out (the entity's, or `activeAt`). */
export const stateOf = (data: RulesData, active: ActiveRule | null, t: number): StatusRulesState => ({
  groups: data.groups,
  places: data.places,
  pausedUntil: data.pausedUntil !== null && data.pausedUntil > t ? data.pausedUntil : null,
  timeZone: data.timeZone,
  active,
  nextChangeAt: nextRulesChange(inputOf(data, t)),
  inside: insidePlaces(data.signals, t),
})
