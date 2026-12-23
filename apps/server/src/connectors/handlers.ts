import { ConnectorRevoked, ConnectorRpcs, type BotId, type ConnectorId } from "@nawah/contracts"
import { Effect, Stream } from "effect"
import { SqlClient } from "effect/sql"
import { Bot } from "../bots/Bot.ts"
import { dieCluster } from "../cluster.ts"
import { cardFor } from "../mcp/cards.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { ConnectorRegistry, type ConnectorSession } from "./ConnectorRegistry.ts"
import { ConnectorService } from "./ConnectorService.ts"
import { CurrentConnector } from "./CurrentConnector.ts"
import { goOffline, goOnline } from "./online.ts"

/**
 * The handlers of one connector socket. Only `hello` and `commands` ever answer `ConnectorRevoked`
 * (the connector deletes its config on it); results and events from a session that is no longer the
 * connector's current one are dropped quietly, so a zombie socket can't make a live one look revoked.
 */
export const connectorHandlers = Effect.gen(function* () {
  const current = yield* CurrentConnector
  const connectors = yield* ConnectorService
  const registry = yield* ConnectorRegistry
  const sql = yield* SqlClient.SqlClient
  const workspace = yield* Workspace
  const botClient = yield* Bot.client
  let session: ConnectorSession | null = null

  yield* Effect.addFinalizer(() => (session ? goOffline(session) : Effect.void))

  /** The Bot a turn belongs to, only when that Bot runs on this connector. */
  const botOfTurn = (turnId: string, connectorId: ConnectorId) =>
    sql<{ botId: string }>`
      SELECT t.bot_id FROM bot_turns t JOIN bots b ON b.id = t.bot_id
      WHERE t.id = ${turnId} AND b.connector_id = ${connectorId}`.pipe(
      Effect.map((rows) => rows[0]?.botId ?? null),
      Effect.orDie,
    )

  return ConnectorRpcs.of({
    "connector.hello": ({ machineName, t3Version, capabilities }) =>
      Effect.gen(function* () {
        if (current.revoked || (yield* connectors.isRevoked(current.connectorId))) return yield* new ConnectorRevoked()
        // Its owner left the workspace since the upgrade: the socket closes, with no answer that would read as revoked.
        if (!(yield* workspace.allowed(current.ownerId))) {
          yield* registry.disconnect(current.connectorId)
          return yield* Effect.never
        }
        yield* connectors.hello(current.connectorId, machineName, t3Version, capabilities ?? [])
        session = yield* goOnline(current.connectorId)
        return { connectorId: current.connectorId }
      }),
    "connector.commands": () =>
      Stream.unwrap(
        Effect.gen(function* () {
          if (current.revoked || (yield* connectors.isRevoked(current.connectorId)))
            return Stream.fail(new ConnectorRevoked())
          return session ? Stream.fromQueue(session.queue) : Stream.empty
        }),
      ),
    "connector.result": (result) => (session ? registry.complete(session, result) : Effect.void),
    "connector.turnEvent": ({ event }) =>
      Effect.gen(function* () {
        const live = session
        if (!live || !(yield* registry.isCurrent(live))) return
        const botId = yield* botOfTurn(event.turnId, live.connectorId)
        if (!botId) return
        const card =
          event._tag === "ApprovalRequested" && event.nawahTool !== undefined
            ? yield* cardFor(live.connectorId, botId as BotId, event.turnId, event.nawahTool)
            : null
        yield* botClient(botId)
          .TurnEvent({ event, ...(card === "none" ? { noCard: true } : card === null ? {} : { action: card }) })
          .pipe(dieCluster, Effect.orDie)
      }),
  })
})
