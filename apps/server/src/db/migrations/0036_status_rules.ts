import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Status rules (specs/status-rules/SPEC.md), all per account.
 * - `status_rule_groups`: my rule groups in priority order. `rules` is an array of the contract's `StatusRule`
 *   (tagged unions inside, so it is read as text and decoded with the contract Schema).
 * - `status_places`: my places by name. **No coordinates anywhere**: the pin lives only on the phone that made it.
 * - `person_place_state`: what each of my devices last said about each place (inside or not, and when).
 * - `person_rules`: the rest of my rule state. `manual_*` is the status I set by hand (`has_manual`; `manual_held_rule`
 *   is the rule that was active then; `manual_frozen` marks one made by Pause); `paused_until` is millis
 *   (PAUSE_FOREVER until I resume); `next_change_at` is when the sweeper must wake my Presence entity.
 * Someone who already had a custom status or Do not disturb keeps it as a manual status.
 */
export const statusRules = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE status_rule_groups (
      id text PRIMARY KEY,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      position integer NOT NULL,
      name text NOT NULL,
      emoji text NOT NULL,
      preset_id text,
      enabled boolean NOT NULL DEFAULT true,
      rules jsonb NOT NULL DEFAULT '[]',
      updated_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX status_rule_groups_person_position ON status_rule_groups (person_id, position)`
  yield* sql`
    CREATE TABLE status_places (
      id text PRIMARY KEY,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      position integer NOT NULL,
      name text NOT NULL,
      emoji text NOT NULL,
      radius_m integer NOT NULL,
      created_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX status_places_person_position ON status_places (person_id, position)`
  yield* sql`
    CREATE TABLE person_place_state (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      place_id text NOT NULL REFERENCES status_places (id) ON DELETE CASCADE,
      device_id text NOT NULL,
      inside boolean NOT NULL,
      at double precision NOT NULL,
      PRIMARY KEY (person_id, place_id, device_id)
    )`
  yield* sql`
    CREATE TABLE person_rules (
      person_id text PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
      has_manual boolean NOT NULL DEFAULT false,
      manual_custom jsonb,
      manual_dnd boolean NOT NULL DEFAULT false,
      manual_held_rule text,
      manual_frozen boolean NOT NULL DEFAULT false,
      paused_until double precision,
      next_change_at double precision,
      time_zone text
    )`
  yield* sql`CREATE INDEX person_rules_next_change ON person_rules (next_change_at) WHERE next_change_at IS NOT NULL`
  yield* sql`
    INSERT INTO person_rules (person_id, has_manual, manual_custom, manual_dnd)
    SELECT person_id, true, custom, dnd FROM person_status WHERE custom IS NOT NULL OR dnd`
})
