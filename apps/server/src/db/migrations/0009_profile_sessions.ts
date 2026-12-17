import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** A person's photo timestamp, and sessions a person can list and revoke (an id that is not the token, a device label). */
export const profileSessions = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE accounts ADD COLUMN photo_updated_at double precision`
  yield* sql`ALTER TABLE sessions ADD COLUMN id text, ADD COLUMN device text`
  yield* sql`UPDATE sessions SET id = gen_random_uuid()::text`
  yield* sql`ALTER TABLE sessions ALTER COLUMN id SET NOT NULL`
  yield* sql`CREATE UNIQUE INDEX sessions_id ON sessions (id)`
})
