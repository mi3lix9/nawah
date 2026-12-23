import type { ConnectorId, T3ThreadId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { ConnectorRegistry } from "../connectors/ConnectorRegistry.ts"
import { now } from "../util.ts"

const HOUR = 3_600_000
/** A follow-up goes on in the T3 thread of the one before it for this long; then the thread goes. */
export const KEEP_ASK_MS = 24 * HOUR
/** T3 that refuses is asked again this much later, and no more after `GIVE_UP_MS`. */
const RETRY_MS = HOUR
const GIVE_UP_MS = 14 * 24 * HOUR

/**
 * The T3 threads of summary turns, on the Bot owner's computer. They hold what people wrote, so each is deleted there
 * once no turn needs it (specs/bot-summaries/SPEC.md §2). The table outlives the Bot and its turns, which a deleted Bot
 * takes along. First a thread is closed, so nothing goes on in it any more; then its computer deletes it when it is on.
 */
export class SummaryThreads extends Context.Service<
  SummaryThreads,
  {
    remember(connectorId: ConnectorId, t3ThreadId: T3ThreadId): Effect.Effect<void>
    /** Closes what nothing needs, and has the computers that are on delete it. */
    readonly round: Effect.Effect<void>
  }
>()("@nawah/server/summaries/SummaryThreads") {
  static readonly layer = Layer.effect(
    SummaryThreads,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const registry = yield* ConnectorRegistry

      const remember = Effect.fn("SummaryThreads.remember")(function* (
        connectorId: ConnectorId,
        t3ThreadId: T3ThreadId,
      ) {
        yield* sql`
          INSERT INTO summary_threads (connector_id, t3_thread_id, created_at)
          VALUES (${connectorId}, ${t3ThreadId}, ${yield* now}) ON CONFLICT DO NOTHING`
      }, Effect.orDie)

      const round = Effect.gen(function* () {
        const t = yield* now
        // Kept while a turn runs there, while its reading may be asked for again, and while the person's next follow-up
        // may go on in it: that one is chosen after its turn is "starting", so a thread is never closed under it.
        yield* sql`
          UPDATE summary_threads s SET delete_at = ${t}
          WHERE s.delete_at IS NULL AND NOT EXISTS (
            SELECT 1 FROM bot_turns t
            WHERE t.connector_id = s.connector_id AND t.t3_thread_id = s.t3_thread_id AND (
              t.ended_at IS NULL OR t.stop_owed
              OR (t.summary_kind = 'reading' AND EXISTS (
                SELECT 1 FROM readings r WHERE r.id = t.summary_id AND r.state IN ('queued', 'running')))
              OR (t.summary_kind = 'ask' AND t.state = 'completed' AND t.ended_at > ${t - KEEP_ASK_MS} AND EXISTS (
                SELECT 1 FROM private_messages p
                WHERE p.id = t.summary_id AND p.closed_at IS NULL AND NOT p.source_changed))
              OR (t.summary_kind = 'ask' AND EXISTS (
                SELECT 1 FROM bot_turns next
                WHERE next.bot_id = t.bot_id AND next.conversation_id = t.conversation_id AND next.asker_id = t.asker_id
                  AND next.summary_kind = 'ask' AND next.state = 'starting'))))`
        const due = yield* sql<{ connectorId: ConnectorId; t3ThreadId: T3ThreadId }>`
          SELECT s.connector_id, s.t3_thread_id FROM summary_threads s JOIN connectors k ON k.id = s.connector_id
          WHERE s.delete_at <= ${t} AND k.revoked_at IS NULL ORDER BY s.delete_at LIMIT 50`
        yield* Effect.forEach(
          due,
          ({ connectorId, t3ThreadId }) =>
            registry
              .send(connectorId, (commandId) => ({ _tag: "DeleteThread", commandId, t3ThreadId }), "20 seconds")
              .pipe(
                Effect.flatMap((r) =>
                  r.ok
                    ? sql`DELETE FROM summary_threads WHERE connector_id = ${connectorId} AND t3_thread_id = ${t3ThreadId}`
                    : later(connectorId, t3ThreadId, t),
                ),
                // Off: the next round asks again, without counting it.
                Effect.catchTag("ConnectorOffline", () => Effect.void),
                Effect.catchTag("CommandTimeout", () => later(connectorId, t3ThreadId, t)),
              ),
          { discard: true, concurrency: "unbounded" },
        )
        yield* sql`
          DELETE FROM summary_threads s USING connectors k
          WHERE k.id = s.connector_id AND (k.revoked_at IS NOT NULL OR (s.tries > 0 AND s.created_at < ${t - GIVE_UP_MS}))`
      }).pipe(Effect.orDie, Effect.withSpan("SummaryThreads.round"))

      const later = (connectorId: ConnectorId, t3ThreadId: T3ThreadId, t: number) =>
        sql`UPDATE summary_threads SET delete_at = ${t + RETRY_MS}, tries = tries + 1
            WHERE connector_id = ${connectorId} AND t3_thread_id = ${t3ThreadId}`

      return SummaryThreads.of({ remember, round })
    }),
  )
}
