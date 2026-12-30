import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { trashUnusedMedia } from "../media/trash.ts"
import { now } from "../util.ts"
import { banEmail } from "./bans.ts"

/**
 * For deleting an account (specs/account-deletion/SPEC.md §4), in the caller's transaction, before `people` loses the row:
 * - their name leaves the reports they sent, and what they said leaves the copies that went along with others';
 * - an open report about them stays with its evidence until it is closed (`purgeReports` takes it then), one that the law
 *   requires as long as it is kept; every other goes now, with its files, and so do the decisions about them;
 * - while a suspension or ban runs, a keyed hash of their email keeps that mailbox from signing up again;
 * - a Channel of theirs that a decision closed goes with them: nobody is left who could have it back;
 * - they aren't a trusted person any more.
 */
export const forgetReportsOf = Effect.fn("forgetReportsOf")(function* (personId: string) {
  const sql = yield* SqlClient.SqlClient
  const [held] = yield* sql<{ email: string; until: number | null }>`
    SELECT p.email, s.until FROM sanctions s JOIN people p ON p.id = s.person_id
    WHERE s.person_id = ${personId} AND (s.until IS NULL OR s.until > ${yield* now})`
  if (held) yield* banEmail(held.email, held.until)
  yield* sql`DELETE FROM sanctions WHERE person_id = ${personId}`
  yield* sql`DELETE FROM report_reviewers WHERE person_id = ${personId}`
  yield* sql`DELETE FROM withheld WHERE author_id = ${personId}`

  const done = sql`(rc.subject_id = ${personId} AND rc.closed_at IS NOT NULL AND NOT rc.keep)`
  const files = yield* sql<{ id: string }>`
    DELETE FROM report_files f USING report_cases rc WHERE rc.id = f.case_id AND ${done} RETURNING f.media_id AS id`
  yield* sql`
    DELETE FROM decisions d WHERE d.subject_id = ${personId} AND NOT EXISTS (
      SELECT 1 FROM report_cases rc WHERE rc.id = d.case_id AND NOT ${done})`
  yield* sql`DELETE FROM report_cases rc WHERE ${done}`
  yield* trashUnusedMedia([...new Set(files.map((f) => f.id))])

  yield* sql`
    UPDATE reports r SET reporter_id = NULL, note = CASE WHEN rc.closed_at IS NULL THEN r.note ELSE '' END
    FROM report_cases rc WHERE rc.id = r.case_id AND r.reporter_id = ${personId}`
  yield* sql`
    UPDATE reports r SET earlier = COALESCE((
      SELECT jsonb_agg(e ORDER BY n) FROM jsonb_array_elements(r.earlier) WITH ORDINALITY AS x (e, n)
      WHERE e -> 'by' ->> 'id' IS DISTINCT FROM ${personId}), '[]'::jsonb)
    FROM report_cases rc WHERE rc.id = r.case_id AND rc.subject_id IS DISTINCT FROM ${personId}
      AND r.earlier @> ${JSON.stringify([{ by: { id: personId } }])}::jsonb`

  // Theirs again, and empty: `eraseAccount` finds a Channel by its owner.
  const closed = yield* sql<{ id: string }>`
    SELECT channel_id AS id FROM parked_channels
    WHERE source = 'channel_members' AND data ->> 'member_id' = ${personId} AND data ->> 'role' = 'owner'`
  const ids = closed.map((c) => c.id)
  yield* sql`
    INSERT INTO channel_members SELECT r.* FROM parked_channels x
      CROSS JOIN LATERAL jsonb_populate_record(NULL::channel_members, x.data) r
    WHERE x.channel_id = ANY(${ids}::text[]) AND x.source = 'channel_members' AND r.member_id = ${personId}`
  yield* sql`UPDATE channels SET handle = NULL WHERE id = ANY(${ids}::text[])`
  yield* sql`
    DELETE FROM parked_channels WHERE channel_id = ANY(${ids}::text[]) OR data ->> 'member_id' = ${personId}`
  yield* sql`
    UPDATE parked_channels SET data = jsonb_set(data, '{linked_by}', '""') WHERE data ->> 'linked_by' = ${personId}`
})
