import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** Sessions a person can list and revoke: an id that is not the token, and a device label. */
export const sessions = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE sessions ADD COLUMN id text, ADD COLUMN device text`
  yield* sql`UPDATE sessions SET id = gen_random_uuid()::text`
  yield* sql`ALTER TABLE sessions ALTER COLUMN id SET NOT NULL`
  yield* sql`CREATE UNIQUE INDEX sessions_id ON sessions (id)`
})
