import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * The server itself (specs/server-owner/SPEC.md): one row with its owner (who signed up with the setup code) and the
 * workspace's Group. Both are null on a server nobody claimed.
 */
export const serverState = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE server_state (
      id boolean PRIMARY KEY DEFAULT true CHECK (id),
      owner_id text REFERENCES people (id) ON DELETE SET NULL,
      home_group_id text REFERENCES groups (id) ON DELETE SET NULL
    )`
  yield* sql`INSERT INTO server_state DEFAULT VALUES`
})
