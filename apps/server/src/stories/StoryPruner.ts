import { Effect } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient, type Statement } from "effect/sql"
import { everyHour } from "../conversations/ReceiptPruner.ts"
import { trashUnusedMedia } from "../media/trash.ts"
import { emptyTrash } from "../messages/MessagePruner.ts"
import { now } from "../util.ts"

/** How long an expired Story that isn't on the profile stays in its author's archive. */
export const STORY_ARCHIVE_MS = 30 * 24 * 60 * 60_000
/** By then no request that saw the Story before it was deleted is still running. */
export const DELETED_STORY_MS = 60 * 60_000
const BATCH = 500

/**
 * In a transaction: erases the Stories `which` picks (a condition on `stories s`), with their viewers and reactions
 * and the files nothing else uses. Messages that quote one say it has ended (`loadStoryRefs`). Returns how many went.
 */
export const eraseStories = Effect.fnUntraced(function* (which: Statement.Fragment) {
  const sql = yield* SqlClient.SqlClient
  const gone = yield* sql<{ mediaId: string | null }>`DELETE FROM stories s WHERE ${which} RETURNING s.media_id`
  yield* trashUnusedMedia([...new Set(gone.flatMap((s) => (s.mediaId === null ? [] : [s.mediaId])))])
  return gone.length
})

/** Erases the Stories whose time is over, `batch` in a transaction, people's and Groups'. Returns how many went. */
export const pruneStories = Effect.fn("pruneStories")(function* (batch: number) {
  const sql = yield* SqlClient.SqlClient
  const t = yield* now
  // Asked again of the row as it is when it goes: one that was just put on the profile stays.
  const over = sql`(s.deleted_at <= ${t - DELETED_STORY_MS}
    OR (NOT s.keep_on_profile AND s.expires_at <= ${t - STORY_ARCHIVE_MS}))`
  let total = 0
  for (;;) {
    const gone = yield* sql.withTransaction(
      eraseStories(sql`s.id = ANY(ARRAY(SELECT s.id FROM stories s WHERE ${over} LIMIT ${batch})) AND ${over}`),
    )
    if (gone === 0) break
    total += gone
  }
  yield* emptyTrash()
  return total
}, Effect.orDie)

/** On whichever runner owns the singleton. */
export const StoryPruner = Singleton.make("StoryPruner", everyHour(pruneStories(BATCH), "removing old Stories"))
