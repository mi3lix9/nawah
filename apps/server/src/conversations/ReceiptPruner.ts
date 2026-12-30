import { RECEIPT_TIMES_MS } from "@nawah/contracts"
import { Effect } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { pruneEmailCodes } from "../auth/EmailCodes.ts"
import { now } from "../util.ts"

const BATCH = 10_000

/**
 * Deletes the receipt_log rows older than RECEIPT_TIMES_MS, `batch` rows per statement so no single delete
 * holds locks or WAL for long. Returns how many went. The index `receipt_log_at` serves the inner select.
 */
export const pruneReceiptLog = Effect.fn("pruneReceiptLog")(function* (batch: number) {
  const sql = yield* SqlClient.SqlClient
  const cutoff = (yield* now) - RECEIPT_TIMES_MS
  let total = 0
  for (;;) {
    const [{ n }] = (yield* sql<{ n: number }>`
      WITH gone AS (
        DELETE FROM receipt_log WHERE ctid IN (SELECT ctid FROM receipt_log WHERE at < ${cutoff} LIMIT ${batch})
        RETURNING 1
      ) SELECT count(*)::int AS n FROM gone`) as [{ n: number }]
    total += n
    if (n < batch) return total
  }
}, Effect.orDie)

/** Runs a round now and then once an hour. A failed round is logged and tried again next hour. */
export const everyHour = <E, R>(round: Effect.Effect<unknown, E, R>, what = "receipt pruning") =>
  round.pipe(
    Effect.catchCause((cause) => Effect.logError(`${what} failed`, cause)),
    Effect.andThen(Effect.sleep("1 hour")),
    Effect.forever,
  )

/** What goes by age alone: old receipts, and email codes, which the Privacy Policy says are erased within a day. */
export const pruneRound = Effect.andThen(pruneEmailCodes(), pruneReceiptLog(BATCH))

/** On whichever runner owns the singleton. */
export const ReceiptPruner = Singleton.make("ReceiptPruner", everyHour(pruneRound, "pruning receipts and email codes"))
