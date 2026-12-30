import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import type { CaseRow } from "./rows.ts"

// The item's own row, kept with its report while that is kept, so that an accepted appeal brings it back as it was.
// Its files are held by `report_files`.

/** In the transaction that decides to delete it. */
export const stashItem = Effect.fnUntraced(function* (c: Pick<CaseRow, "id" | "kind" | "targetId">) {
  const sql = yield* SqlClient.SqlClient
  if (c.kind === "message") {
    yield* sql`
      UPDATE report_cases SET stash = (
        SELECT jsonb_build_object('row', to_jsonb(m), 'files', (
          SELECT COALESCE(jsonb_agg(x.media_id), '[]'::jsonb) FROM message_media x WHERE x.message_id = m.id))
        FROM messages m WHERE m.id = ${c.targetId} AND m.deleted_at IS NULL)
      WHERE id = ${c.id} AND stash IS NULL`
    // It may have been edited since it was reported: what it holds now has to come back too.
    yield* sql`
      INSERT INTO report_files SELECT ${c.id}, media_id FROM message_media WHERE message_id = ${c.targetId}
      ON CONFLICT DO NOTHING`
  }
  if (c.kind === "story")
    yield* sql`
      UPDATE report_cases SET stash = (SELECT to_jsonb(s) FROM stories s WHERE s.id = ${c.targetId} AND s.deleted_at IS NULL)
      WHERE id = ${c.id} AND stash IS NULL`
})

/** In a transaction. False when there is nothing to bring back: its row is gone, with its chat or by age. */
export const unstashMessage = Effect.fnUntraced(function* (caseId: string) {
  const sql = yield* SqlClient.SqlClient
  const [back] = yield* sql<{ id: string; threadRootId: string | null; files: ReadonlyArray<string> }>`
    UPDATE messages m SET body = r.body, content = r.content, link_url = r.link_url, page_images = r.page_images,
      poll_closed_at = r.poll_closed_at, mentions = r.mentions, stickers = r.stickers, thread_title = r.thread_title,
      thread_title_by = r.thread_title_by, deleted_at = NULL
    FROM report_cases rc CROSS JOIN LATERAL jsonb_populate_record(NULL::messages, rc.stash -> 'row') r
    WHERE rc.id = ${caseId} AND rc.stash IS NOT NULL AND m.id = r.id AND m.deleted_at IS NOT NULL
    RETURNING m.id, m.thread_root_id, rc.stash -> 'files' AS files`
  if (!back) return false
  yield* sql`
    INSERT INTO message_media (message_id, media_id) SELECT ${back.id}, id FROM media WHERE id = ANY(${back.files}::text[])
    ON CONFLICT DO NOTHING`
  if (back.threadRootId !== null)
    yield* sql`UPDATE messages SET reply_count = reply_count + 1 WHERE id = ${back.threadRootId}`
  return true
})

/** The same for a Story, whose row goes an hour after it was deleted. */
export const unstashStory = Effect.fnUntraced(function* (caseId: string) {
  const sql = yield* SqlClient.SqlClient
  const back = yield* sql`
    INSERT INTO stories SELECT r.* FROM report_cases rc
      CROSS JOIN LATERAL jsonb_populate_record(NULL::stories, rc.stash) r
      JOIN people p ON p.id = r.author_id
    WHERE rc.id = ${caseId} AND rc.stash IS NOT NULL
      AND (r.owner_kind <> 'group' OR EXISTS (SELECT 1 FROM groups g WHERE g.id = r.owner_id))
    ON CONFLICT (id) DO UPDATE SET deleted_at = NULL RETURNING id`
  return back.length > 0
})
