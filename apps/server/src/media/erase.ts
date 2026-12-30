import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { eraseStories } from "../stories/StoryPruner.ts"
import { dropMessageFiles, trashUnusedMedia } from "./trash.ts"

const BATCH = 500

/**
 * For deleting an account (specs/account-deletion/SPEC.md): takes the files off every message `memberId` wrote, erases
 * their Stories, and trashes each of their uploads that nobody else uses. One that somebody does (a forward, a sticker, a
 * Channel's post) stays, without its uploader. In short transactions, and it can run again. The caller deletes or empties
 * those messages first, since their `content` names the files, and removes the photo at `accountPhotoKey(memberId)`. The
 * stored bytes go in the next hourly round.
 */
export const eraseFilesOf = Effect.fn("eraseFilesOf")(function* (memberId: string) {
  const sql = yield* SqlClient.SqlClient
  yield* sql.withTransaction(
    Effect.andThen(dropMessageFiles(sql`m.author_id = ${memberId}`), eraseStories(sql`s.author_id = ${memberId}`)),
  )
  for (;;) {
    const uploads = yield* sql<{ id: string }>`
      SELECT id FROM media WHERE uploader_id = ${memberId} ORDER BY id LIMIT ${BATCH}`
    if (uploads.length === 0) return
    const ids = uploads.map((m) => m.id)
    yield* sql.withTransaction(
      Effect.andThen(trashUnusedMedia(ids), sql`UPDATE media SET uploader_id = '' WHERE id = ANY(${ids}::text[])`),
    )
  }
})
