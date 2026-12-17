import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** The hourly prune deletes receipt_log rows by age (48 h): it must not scan the table to find them. */
export const receiptLogPruneIndex = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`CREATE INDEX receipt_log_at ON receipt_log (at)`
})
