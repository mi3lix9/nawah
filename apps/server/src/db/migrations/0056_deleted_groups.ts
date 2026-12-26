import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Deleting a Group (groups/GroupDeletion.ts).
 * - `deleted_groups`: Groups their owner deleted. `Workspace.groupShown` hides them; GroupPurger removes them for good.
 * - `parked_rows`: their `group_members`, `group_member_roles` and `participants`, taken out of those tables as they
 *   were (`to_jsonb`), so that nothing which asks who is in a Group or a conversation lets anyone in. Bringing the Group
 *   back puts them in again; a column added to one of the three later must take a null, or be filled in there.
 *
 * Taking the rows out isn't leaving: the triggers that forget someone's summaries when they leave stay out of it.
 */
export const deletedGroups = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  // `deleted_group_id`, not `group_id`: the conditions in Workspace.ts compare it with a column of the query around them.
  yield* sql`
    CREATE TABLE deleted_groups (
      deleted_group_id text PRIMARY KEY REFERENCES groups (id) ON DELETE CASCADE,
      deleted_at double precision NOT NULL
    )`
  yield* sql`
    CREATE TABLE parked_rows (
      deleted_group_id text NOT NULL REFERENCES deleted_groups (deleted_group_id) ON DELETE CASCADE,
      source text NOT NULL CHECK (source IN ('group_members', 'group_member_roles', 'participants')),
      data jsonb NOT NULL
    )`
  yield* sql`CREATE INDEX parked_rows_group ON parked_rows (deleted_group_id, source)`
  for (const [trigger, table] of [
    ["summaries_participant_left", "participants"],
    ["summaries_member_left", "group_members"],
  ] as const) {
    yield* sql`DROP TRIGGER ${sql(trigger)} ON ${sql(table)}`
    yield* sql`
      CREATE TRIGGER ${sql(trigger)} AFTER DELETE ON ${sql(table)}
      FOR EACH ROW WHEN (current_setting('nawah.parking', true) IS DISTINCT FROM 'on')
      EXECUTE FUNCTION ${sql(trigger)}()`
  }
})
