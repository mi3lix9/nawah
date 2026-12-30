import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { eraseStories } from "../stories/StoryPruner.ts"
import { dropMessageFiles, trashUnusedMedia } from "./trash.ts"

/**
 * For deleting an account (specs/data-cleanup/SPEC.md §5), in the caller's transaction: takes the files off every
 * message `memberId` wrote, erases their Stories, and trashes each of their uploads that nobody else uses (a forward, a
 * sticker). The caller deletes or empties those messages in the same transaction, since their `content` still names the
 * files, and removes the photo at `accountPhotoKey(memberId)`. The stored bytes go in the next hourly round.
 */
export const eraseFilesOf = Effect.fn("eraseFilesOf")(function* (memberId: string) {
  const sql = yield* SqlClient.SqlClient
  yield* dropMessageFiles(sql`m.author_id = ${memberId}`)
  yield* eraseStories(sql`s.author_id = ${memberId}`)
  const uploads = yield* sql<{ id: string }>`SELECT id FROM media WHERE uploader_id = ${memberId}`
  yield* trashUnusedMedia(uploads.map((m) => m.id))
})
