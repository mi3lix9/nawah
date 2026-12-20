import { Effect } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { Presence } from "../presence/Presence.ts"
import { asPerson, now } from "../util.ts"

export const SWEEP_RULES_EVERY = "30 seconds"
const BATCH = 500

/**
 * Wakes the `Presence` entity of everyone whose next rule change has passed, so time rules fire even when every
 * device of theirs is off and the entity was put to sleep. The entity moves `next_change_at` on when it runs, so
 * the same row isn't found again next round. Returns how many it woke.
 */
export const wakeDue = Effect.fn("wakeDue")(function* () {
  const sql = yield* SqlClient.SqlClient
  const presence = yield* Presence.client
  const t = yield* now
  const due = yield* sql<{ personId: string }>`
    SELECT person_id FROM person_rules WHERE next_change_at <= ${t} ORDER BY next_change_at LIMIT ${BATCH}`
  yield* Effect.forEach(
    due,
    ({ personId }) =>
      presence(asPerson(personId))
        .RulesChanged({ freezeUntil: null, quiet: false })
        .pipe(Effect.catchCause((cause) => Effect.logError("waking a status rule failed", cause))),
    { discard: true, concurrency: 8 },
  )
  return due.length
}, Effect.orDie)

/** A round now and then every 30 s. A failed round is logged and tried again. */
export const everyHalfMinute = <E, R>(round: Effect.Effect<unknown, E, R>) =>
  round.pipe(
    Effect.catchCause((cause) => Effect.logError("status rule sweep failed", cause)),
    Effect.andThen(Effect.sleep(SWEEP_RULES_EVERY)),
    Effect.forever,
  )

/** On whichever runner owns the singleton. */
export const StatusRulesSweeper = Singleton.make("StatusRulesSweeper", everyHalfMinute(wakeDue()))
