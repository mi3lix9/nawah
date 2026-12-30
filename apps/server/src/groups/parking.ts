import type { BotId, GroupId, PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import type { Workspace } from "../workspace/Workspace.ts"
import { memberPersons } from "./membership.ts"

// Who is in a deleted Group, taken out of the tables that let people in and put back (migration 0056). Each is part of
// a transaction of the caller, who holds the Group's row lock.

type Sql = SqlClient.SqlClient

export const park = Effect.fnUntraced(function* (sql: Sql, groupId: GroupId) {
  yield* sql`SELECT set_config('nawah.parking', 'on', true)`
  // Roles before members: they go with their member.
  yield* sql`
    WITH gone AS (DELETE FROM group_member_roles WHERE group_id = ${groupId} RETURNING *)
    INSERT INTO parked_rows SELECT ${groupId}, 'group_member_roles', to_jsonb(gone) FROM gone`
  yield* sql`
    WITH gone AS (DELETE FROM group_members WHERE group_id = ${groupId} RETURNING *)
    INSERT INTO parked_rows SELECT ${groupId}, 'group_members', to_jsonb(gone) FROM gone`
  yield* sql`
    WITH gone AS (
      DELETE FROM participants WHERE conversation_id IN (SELECT id FROM conversations WHERE group_id = ${groupId})
      RETURNING *)
    INSERT INTO parked_rows SELECT ${groupId}, 'participants', to_jsonb(gone) FROM gone`
  yield* sql`SELECT set_config('nawah.parking', 'off', true)`
})

/** Deletes the Group as of `t`. Answers who was in it and the Bots whose turns there must stop; null: it was deleted before. */
export const putAway = Effect.fnUntraced(function* (sql: Sql, groupId: GroupId, t: number) {
  const first = yield* sql`
    INSERT INTO deleted_groups (deleted_group_id, deleted_at) VALUES (${groupId}, ${t})
    ON CONFLICT DO NOTHING RETURNING deleted_group_id`
  if (first.length === 0) return null
  const people = yield* memberPersons(sql, groupId)
  // Its Bots, and those that are answering here as guests.
  const bots = yield* sql<{ id: BotId }>`
    SELECT member_id AS id FROM group_members WHERE group_id = ${groupId} AND member_id LIKE 'b\\_%'
    UNION
    SELECT t.bot_id FROM bot_turns t JOIN conversations c ON c.id = t.conversation_id
    WHERE c.group_id = ${groupId} AND t.state IN ('queued', 'starting', 'running', 'awaiting-approval')`
  yield* park(sql, groupId)
  return { people, bots: bots.map((b) => b.id) }
})

/** A deleted Group whose owner is among the parked: without them nobody can bring it back. */
export const ownerParked = (sql: Sql) => sql`EXISTS (
  SELECT 1 FROM parked_rows o JOIN groups og ON og.id = o.deleted_group_id
  WHERE o.deleted_group_id = d.deleted_group_id AND o.source = 'group_members' AND o.data ->> 'member_id' = og.owner_id)`

/** The person left the company: they and their Bots don't come back with this deleted Group. */
export const forgetParked = (sql: Sql, groupId: GroupId, personId: PersonId) => sql`
  DELETE FROM parked_rows WHERE deleted_group_id = ${groupId}
    AND (data ->> 'member_id' = ${personId} OR data ->> 'member_id' IN (SELECT id FROM bots WHERE owner_id = ${personId}))`

/**
 * Without the accounts that are gone, the people who aren't in the workspace any more, and the Bots that their owner
 * moved elsewhere in the meantime. The rows leave `parked_rows` with the Group's row in `deleted_groups`.
 */
export const unpark = Effect.fnUntraced(function* (sql: Sql, workspace: Workspace["Service"], groupId: GroupId) {
  const rows = (table: "group_members" | "group_member_roles" | "participants") => sql`
    SELECT r.* FROM parked_rows x CROSS JOIN LATERAL jsonb_populate_record(NULL::${sql(table)}, x.data) r
      JOIN accounts a ON a.id = r.member_id AND a.deleted_at IS NULL LEFT JOIN bots b ON b.id = r.member_id
    WHERE x.deleted_group_id = ${groupId} AND x.source = ${table}
      AND (b.id IS NOT NULL OR ${workspace.isMember(sql`r.member_id`)})
      AND (b.id IS NULL OR b.kind = 'everywhere' OR (b.kind = 'group' AND b.home_group_id = ${groupId}))`
  yield* sql`INSERT INTO group_members ${rows("group_members")}`
  yield* sql`INSERT INTO group_member_roles ${rows("group_member_roles")}`
  yield* sql`INSERT INTO participants ${rows("participants")} ON CONFLICT DO NOTHING`
})
