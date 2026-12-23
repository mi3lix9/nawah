import type { BotId, ReadingId } from "@nawah/contracts"
import { Duration, Effect } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { Bot } from "../bots/Bot.ts"
import { now } from "../util.ts"
import { PrivateMessages } from "./PrivateMessages.ts"
import { ReadingService } from "./ReadingService.ts"
import { SummaryChanges } from "./SummaryChanges.ts"
import { SummaryThreads } from "./SummaryThreads.ts"

export const READINGS_EVERY = Duration.seconds(15)
export const THREADS_EVERY = Duration.seconds(30)
/** A reading handed on that no entity took (the call was lost) is handed on again after this long. */
const REDISPATCH_AFTER_MS = 5 * 60_000
const PRUNE_EVERY_MS = 60 * 60_000

/** Hands queued readings to their Bots, each once: the row is marked in the statement that claims it. */
const dispatch = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const client = yield* Bot.client
  const t = yield* now
  const claimed = yield* sql<{ id: ReadingId; botId: BotId }>`
    UPDATE readings SET dispatched_at = ${t}
    WHERE id IN (
      SELECT id FROM readings
      WHERE state = 'queued' AND (dispatched_at IS NULL OR dispatched_at < ${t - REDISPATCH_AFTER_MS})
      ORDER BY created_at LIMIT 100 FOR UPDATE SKIP LOCKED)
    RETURNING id, bot_id`
  yield* Effect.forEach(
    claimed,
    (r) =>
      client(r.botId)
        .Read({ readingId: r.id })
        .pipe(Effect.catchCause((cause) => Effect.logError("handing a reading to its Bot failed", cause))),
    { discard: true, concurrency: 8 },
  )
})

/** When this runner last pruned; once an hour is plenty. */
let lastPrune = Number.NEGATIVE_INFINITY

/** One round: rooms that are due, questions that got lost, everything queued, and what people must still be told. */
export const readingRound = Effect.gen(function* () {
  const readings = yield* ReadingService
  yield* readings.claimDue
  yield* (yield* PrivateMessages).recover
  yield* dispatch
  const t = yield* now
  if (t - lastPrune >= PRUNE_EVERY_MS) {
    lastPrune = t
    yield* readings.prune
  }
  yield* (yield* SummaryChanges).drain
})

/** A pause on the real clock, as in `AutomationScheduler`: a TestClock jump must not run thousands of rounds. */
const pause = (ms: number) =>
  Effect.callback<void>((resume) => {
    const timer = setTimeout(() => resume(Effect.void), ms)
    return Effect.sync(() => clearTimeout(timer))
  })

/** Deletes the T3 threads nothing needs any more. Apart from the rounds: a computer that doesn't answer holds up nobody. */
export const SummaryThreadSweeper = Singleton.make(
  "SummaryThreadSweeper",
  Effect.flatMap(Effect.service(SummaryThreads), (threads) => threads.round).pipe(
    Effect.catchCause((cause) => Effect.logError("deleting summary threads failed", cause)),
    Effect.andThen(pause(Duration.toMillis(THREADS_EVERY))),
    Effect.forever,
  ),
)

/** A round now and then every 15 s, on whichever runner owns the singleton. A failed round is logged and tried again. */
export const ReadingScheduler = Singleton.make(
  "ReadingScheduler",
  readingRound.pipe(
    Effect.catchCause((cause) => Effect.logError("reading scheduler round failed", cause)),
    Effect.andThen(pause(Duration.toMillis(READINGS_EVERY))),
    Effect.forever,
  ),
)
