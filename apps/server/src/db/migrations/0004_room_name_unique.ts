import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** Room names are unique per Group; the service checked, but two concurrent creates both passed. */
export const roomNameUnique = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  // Databases that raced before this index get their later duplicates renamed rather than failing the migration.
  // The suffix is the row's rank among its namesakes. It can land on a name that already exists
  // (`dup` #2 -> `dup-2`), so repeat until no namesakes are left; each pass keeps the first of every name.
  while (true) {
    const renamed = yield* sql`
      UPDATE rooms SET name = left(rooms.name, 36) || '-' || x.n
      FROM (
        SELECT id, row_number() OVER (PARTITION BY group_id, name ORDER BY position, id) AS n FROM rooms
      ) x
      WHERE rooms.id = x.id AND x.n > 1
      RETURNING rooms.id`
    if (renamed.length === 0) break
  }
  yield* sql`CREATE UNIQUE INDEX rooms_group_name ON rooms (group_id, name)`
})
