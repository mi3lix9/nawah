import type { SqlClient } from "effect/sql"

/**
 * Of a file `m`: only a report still keeps it. Its uploader deleted what showed it, and can't open it any more, as
 * without a report: that they could would tell them of one.
 */
export const onlyEvidence = (sql: SqlClient.SqlClient) => sql`(
  EXISTS (SELECT 1 FROM report_files r WHERE r.media_id = m.id)
  AND NOT EXISTS (SELECT 1 FROM message_media x WHERE x.media_id = m.id)
  AND NOT EXISTS (SELECT 1 FROM stories s WHERE s.media_id = m.id AND s.deleted_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM stickers k WHERE k.media_id = m.id AND k.deleted_at IS NULL))`

/**
 * `viewer` may read report `rc` (a row of `report_cases`): the owner every one, a trusted person every one that isn't
 * about them.
 */
export const mayReview = (sql: SqlClient.SqlClient, viewer: string, ownerId: string | null) =>
  viewer === ownerId
    ? sql`TRUE`
    : sql`(EXISTS (SELECT 1 FROM report_reviewers rv WHERE rv.person_id = ${viewer}) AND rc.subject_id IS DISTINCT FROM ${viewer})`

/** Of a file `m`: it is in a report `viewer` may read. */
export const evidenceFor = (sql: SqlClient.SqlClient, viewer: string, ownerId: string | null) => sql`EXISTS (
  SELECT 1 FROM report_files rf JOIN report_cases rc ON rc.id = rf.case_id
  WHERE rf.media_id = m.id AND ${mayReview(sql, viewer, ownerId)})`
