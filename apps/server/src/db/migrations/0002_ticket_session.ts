import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** A ticket belongs to the session that asked for it: sign-out takes its tickets with it. */
export const ticketSession = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  // Tickets live 60 s; the ones in flight at migration time are not worth migrating.
  yield* sql`DELETE FROM ws_tickets`
  yield* sql`ALTER TABLE ws_tickets ADD COLUMN session_hash text NOT NULL REFERENCES sessions (token_hash) ON DELETE CASCADE`
})
