import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** Room names are unique per Group; the service checked, but two concurrent creates both passed. */
export const roomNameUnique = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  // Databases that raced before this index get their later duplicates renamed rather than failing the migration.
  yield* sql`
    UPDATE rooms SET name = left(name, 30) || '-' || substr(id, 3, 8)
    WHERE id IN (
      SELECT id FROM (
        SELECT id, row_number() OVER (PARTITION BY group_id, name ORDER BY position, id) AS n FROM rooms
      ) x WHERE n > 1)`
  yield* sql`CREATE UNIQUE INDEX rooms_group_name ON rooms (group_id, name)`
})
