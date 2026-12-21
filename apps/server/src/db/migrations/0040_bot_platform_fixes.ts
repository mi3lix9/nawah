import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Fixes from the proactive-Bots review (specs/bot-platform/SPEC.md §8).
 * - `outside_threads` keys are per contact: a key another contact named (a webhook `thread`, an email Message-ID)
 *   never puts someone in their Thread.
 * - The scheduler's dispatch claims queued runs no turn took yet, oldest first: an index that matches.
 */
export const botPlatformFixes = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE outside_threads DROP CONSTRAINT outside_threads_pkey`
  yield* sql`ALTER TABLE outside_threads ADD PRIMARY KEY (connection_id, contact_id, thread_key)`
  yield* sql`
    CREATE INDEX automation_runs_waiting ON automation_runs (started_at)
    WHERE outcome = 'queued' AND turn_id IS NULL`
})
