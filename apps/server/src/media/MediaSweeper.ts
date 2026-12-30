import { Effect } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { everyHour } from "../conversations/ReceiptPruner.ts"
import { emptyTrash } from "../messages/MessagePruner.ts"
import { now } from "../util.ts"
import { pendingActions, trashUnusedMedia, unusedMedia } from "./trash.ts"

const DAY_MS = 24 * 60 * 60_000
/** An upload that nothing uses is kept this long: its message may still be on the way. */
export const UNSENT_MS = DAY_MS
const PAGE = 1_000

/** The last file a round looked at, by age. */
export interface SweepCursor {
  readonly createdAt: number
  readonly id: string
}
export const FIRST: SweepCursor = { createdAt: -Infinity, id: "" }

/**
 * Trashes the files after `from` (oldest first) that nothing uses and that are older than UNSENT_MS, a page at a time.
 * Reading takes no lock; the few unused files of a page are locked and asked again in a transaction of their own, so an
 * upload or a send never waits for more than that. Returns where to go on and how many went.
 */
export const sweepMedia = Effect.fn("sweepMedia")(function* (from: SweepCursor, page: number = PAGE) {
  const sql = yield* SqlClient.SqlClient
  const t = yield* now
  let next = from
  let trashed = 0
  for (;;) {
    // The page first and the question after: a limit on the unused ones would read the whole table to find a few.
    const files = yield* sql<SweepCursor & { unused: boolean }>`
      WITH ${pendingActions(sql)}, page AS MATERIALIZED (
        SELECT id, created_at, fetched_at FROM media
        WHERE (created_at, id) > (${next.createdAt}::float8, ${next.id}::text) AND created_at < ${t - UNSENT_MS}
        ORDER BY created_at, id LIMIT ${page})
      SELECT m.id, m.created_at, ${unusedMedia(sql, t)} AS unused FROM page m ORDER BY m.created_at, m.id`
    const unused = files.filter((f) => f.unused).map((f) => f.id)
    if (unused.length > 0) trashed += yield* sql.withTransaction(trashUnusedMedia(unused))
    const last = files.at(-1)
    if (last) next = { createdAt: last.createdAt, id: last.id }
    if (files.length < page) return { next, trashed }
  }
}, Effect.orDie)

/**
 * One round after another: each goes on where the last one ended, and once a day (and at the start) from the beginning,
 * for files that lost their last use without a delete, such as a preview's old image.
 */
export const sweepRounds = Effect.sync(() => {
  let cursor = FIRST
  let wholeAt = -Infinity
  return Effect.gen(function* () {
    const t = yield* now
    const whole = t - wholeAt >= DAY_MS
    const { next, trashed } = yield* sweepMedia(whole ? FIRST : cursor)
    // Only after it went through: a round that failed is done again from where it began.
    cursor = next
    if (whole) wholeAt = t
    yield* emptyTrash()
    return trashed
  })
})

/** On whichever runner owns the singleton. */
export const MediaSweeper = Singleton.make(
  "MediaSweeper",
  Effect.flatMap(sweepRounds, (round) => everyHour(round, "removing unused files")),
)
