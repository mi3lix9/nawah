import type { GroupId } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"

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

/**
 * Without the accounts that are gone, and without Bots that their owner moved elsewhere in the meantime. The rows leave
 * `parked_rows` with the Group's row in `deleted_groups`.
 */
export const unpark = Effect.fnUntraced(function* (sql: Sql, groupId: GroupId) {
  const rows = (table: "group_members" | "group_member_roles" | "participants") => sql`
    SELECT r.* FROM parked_rows x CROSS JOIN LATERAL jsonb_populate_record(NULL::${sql(table)}, x.data) r
      JOIN accounts a ON a.id = r.member_id AND a.deleted_at IS NULL LEFT JOIN bots b ON b.id = r.member_id
    WHERE x.deleted_group_id = ${groupId} AND x.source = ${table}
      AND (b.id IS NULL OR b.kind = 'everywhere' OR (b.kind = 'group' AND b.home_group_id = ${groupId}))`
  yield* sql`INSERT INTO group_members ${rows("group_members")}`
  yield* sql`INSERT INTO group_member_roles ${rows("group_member_roles")}`
  yield* sql`INSERT INTO participants ${rows("participants")} ON CONFLICT DO NOTHING`
})
