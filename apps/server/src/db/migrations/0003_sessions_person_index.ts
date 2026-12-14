import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** `sessions.person_id` has a foreign key but no index: deleting or purging by person scanned the table. */
export const sessionsPersonIndex = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`CREATE INDEX sessions_person ON sessions (person_id)`
})
