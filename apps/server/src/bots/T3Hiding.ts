import { CAPABILITY_HIDE_THREADS, type BotId, type ConnectorId, type T3ThreadId } from "@nawah/contracts"
import { Context, Effect, Layer, Semaphore } from "effect"
import { SqlClient } from "effect/sql"
import { ConnectorRegistry } from "../connectors/ConnectorRegistry.ts"

/** Threads per `HideThreads`: one T3 dispatch each, four at a time on the computer. */
const BATCH = 100

/**
 * Hides a Bot's earlier T3 threads from its owner's T3 lists, or shows them again, as its `hide_in_t3` says. New turns
 * tag their own thread (`StartTurn.hideInT3`); this is for the threads from before: when the setting changes, and for
 * every Bot once after migration 0061. A Bot is done (`t3_hidden_synced`) once its computer answered for all of them;
 * until then each time the computer comes on asks again, and asking twice changes nothing. Summary threads are left
 * alone: they are always hidden, and deleted soon.
 */
export class T3Hiding extends Context.Service<
  T3Hiding,
  {
    /** Brings the Bots on this computer up to date, if it is on and can. Never fails. */
    sync(connectorId: ConnectorId): Effect.Effect<void>
  }
>()("@nawah/server/bots/T3Hiding") {
  static readonly layer = Layer.effect(
    T3Hiding,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const registry = yield* ConnectorRegistry
      // One round at a time: two would send the same threads twice, and could cross a change of the setting.
      const lock = Semaphore.makeUnsafe(1)

      const syncBot = (connectorId: ConnectorId, botId: BotId, hidden: boolean) =>
        Effect.gen(function* () {
          const rows = yield* sql<{ t3ThreadId: T3ThreadId }>`
            SELECT DISTINCT t3_thread_id FROM bot_turns
            WHERE bot_id = ${botId} AND connector_id = ${connectorId} AND t3_thread_id IS NOT NULL
              AND summary_kind IS NULL`
          const ids = rows.map((r) => r.t3ThreadId)
          for (let i = 0; i < ids.length; i += BATCH) {
            const t3ThreadIds = ids.slice(i, i + BATCH)
            const r = yield* registry.send(
              connectorId,
              (commandId) => ({ _tag: "HideThreads", commandId, t3ThreadIds, hidden }),
              "60 seconds",
            )
            if (!r.ok) return yield* Effect.logWarning(`T3 didn't hide the threads of Bot ${botId}: ${r.error}`)
          }
          // Not when the owner changed it meanwhile: that change asks again.
          yield* sql`UPDATE bots SET t3_hidden_synced = true WHERE id = ${botId} AND hide_in_t3 = ${hidden}`
        })

      const sync = (connectorId: ConnectorId) =>
        lock
          .withPermits(1)(
            Effect.gen(function* () {
              const [able] = yield* sql`
                SELECT 1 FROM connectors
                WHERE id = ${connectorId} AND revoked_at IS NULL AND capabilities ? ${CAPABILITY_HIDE_THREADS}`
              if (!able) return
              const bots = yield* sql<{ id: BotId; hideInT3: boolean }>`
                SELECT id, hide_in_t3 FROM bots WHERE connector_id = ${connectorId} AND NOT t3_hidden_synced`
              for (const bot of bots) yield* syncBot(connectorId, bot.id, bot.hideInT3)
            }),
          )
          .pipe(
            // Off or slow: its next hello asks again.
            Effect.catchTags({ ConnectorOffline: () => Effect.void, CommandTimeout: () => Effect.void }),
            Effect.catchCause((cause) => Effect.logError("hiding Bot threads in T3 failed", cause)),
            Effect.withSpan("T3Hiding.sync"),
          )

      return T3Hiding.of({ sync })
    }),
  )
}
