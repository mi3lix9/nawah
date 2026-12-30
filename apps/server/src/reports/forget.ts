import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { now } from "../util.ts"
import { banEmail } from "./bans.ts"

/**
 * For deleting an account (specs/safety/REPORTS.md §9), in the caller's transaction, before `people` loses the row:
 * - their name leaves the reports they sent; the reports stay;
 * - an open report about them stays with its evidence until it is closed, and then as long as every other;
 * - decisions about them go, but for those of an open report or a waiting appeal, which go with it;
 * - while a suspension or ban runs, a keyed hash of their email keeps them from signing up again;
 * - they aren't a trusted person any more.
 * Their files that a report holds stay for it: `eraseFilesOf` leaves them out by itself.
 */
export const forgetReportsOf = Effect.fn("forgetReportsOf")(function* (personId: string) {
  const sql = yield* SqlClient.SqlClient
  const [held] = yield* sql<{ email: string; until: number | null }>`
    SELECT p.email, s.until FROM sanctions s JOIN people p ON p.id = s.person_id
    WHERE s.person_id = ${personId} AND (s.until IS NULL OR s.until > ${yield* now})`
  if (held) yield* banEmail(held.email, held.until)
  yield* sql`UPDATE reports SET reporter_id = NULL WHERE reporter_id = ${personId}`
  yield* sql`
    DELETE FROM decisions d WHERE d.subject_id = ${personId} AND NOT EXISTS (
      SELECT 1 FROM report_cases rc WHERE rc.id = d.case_id AND rc.closed_at IS NULL)`
  yield* sql`DELETE FROM sanctions WHERE person_id = ${personId}`
  yield* sql`DELETE FROM report_reviewers WHERE person_id = ${personId}`
  yield* sql`DELETE FROM withheld WHERE author_id = ${personId}`
})
