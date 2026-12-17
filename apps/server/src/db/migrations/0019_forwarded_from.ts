import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** A forwarded copy remembers the original author ("Forwarded from …"); null for normal messages and hidden senders. */
export const forwardedFrom = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE messages ADD COLUMN forwarded_from text`
})
