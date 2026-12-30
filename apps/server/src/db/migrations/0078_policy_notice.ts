import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * The notice about the policies that people have been shown, its date and sentence (specs/policies/SPEC.md §6). Any other
 * one is new to them, and must come 14 days before its date.
 */
export const policyNotice = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE server_state ADD COLUMN policy_notice text`
})
