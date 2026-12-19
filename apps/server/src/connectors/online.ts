import type { ConnectorId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { Bot } from "../bots/Bot.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { ConnectorRegistry, type ConnectorSession } from "./ConnectorRegistry.ts"

/**
 * Tells every Bot on a computer that it went up or down. A Bot that can't be reached is not our problem here.
 * A Bot coming up is first delivered what it missed while its computer was off.
 */
const tellBots = (connectorId: ConnectorId, up: boolean) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const client = yield* Bot.client
    const conversations = yield* ConversationService
    // The Bots made on this computer, and the Bots people run on it.
    const rows = yield* sql<{ id: string; own: boolean }>`
      SELECT id, true AS own FROM bots WHERE connector_id = ${connectorId}
      UNION SELECT bot_id, false FROM bot_runners WHERE connector_id = ${connectorId}
        AND bot_id NOT IN (SELECT id FROM bots WHERE connector_id = ${connectorId})`
    yield* Effect.forEach(
      rows,
      (r) =>
        Effect.gen(function* () {
          if (up && r.own)
            yield* conversations
              .markAllDelivered(r.id)
              .pipe(Effect.catchCause((cause) => Effect.logError("bot catch-up failed", cause)))
          yield* (up ? client(r.id).ConnectorUp({ connectorId }) : client(r.id).ConnectorDown({ connectorId })).pipe(
            Effect.ignoreCause,
          )
        }),
      { concurrency: 5, discard: true },
    )
  }).pipe(Effect.ignoreCause)

/** The connector said hello: it is online, and its Bots start waiting turns. */
export const goOnline = (connectorId: ConnectorId) =>
  Effect.gen(function* () {
    const session = yield* (yield* ConnectorRegistry).register(connectorId)
    yield* tellBots(connectorId, true)
    return session
  })

/** The socket closed. Only the connector's current session going away takes its Bots offline. */
export const goOffline = (session: ConnectorSession) =>
  Effect.gen(function* () {
    if (yield* (yield* ConnectorRegistry).unregister(session)) yield* tellBots(session.connectorId, false)
  })

/** The owner revoked the computer: its Bots are off. */
export const wentOffline = (connectorId: ConnectorId) => tellBots(connectorId, false)

/** A Bot was just created on a computer that may already be online. */
export const syncBot = (connectorId: ConnectorId) =>
  Effect.gen(function* () {
    if (yield* (yield* ConnectorRegistry).isOnline(connectorId)) yield* tellBots(connectorId, true)
  })
