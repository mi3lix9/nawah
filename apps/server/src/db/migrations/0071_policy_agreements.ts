import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * What each person agreed to, and when (specs/policies/SPEC.md §3). A row also says that they ticked "I am 16 or older".
 * Older versions stay, as the record; all of them go with the person.
 */
export const policyAgreements = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE policy_agreements (
      person_id text NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      version text NOT NULL,
      agreed_at bigint NOT NULL,
      PRIMARY KEY (person_id, version)
    )`
})
