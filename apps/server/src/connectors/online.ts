import type { ConnectorId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { Bot } from "../bots/Bot.ts"
import { T3Hiding } from "../bots/T3Hiding.ts"
import { BotConsent } from "../consent/BotConsent.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { ConnectorRegistry, type ConnectorSession } from "./ConnectorRegistry.ts"

/**
 * Tells every Bot on a computer that it went up or down. A Bot that can't be reached is not our problem here.
 * A Bot coming up is first delivered what it missed while its computer was off.
 */
const tellBots = (connectorId: ConnectorId, up: boolean, forGood = false) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const client = yield* Bot.client
    const conversations = yield* ConversationService
    // A Bot that has moved away may still have a run to stop here.
    const rows = yield* sql<{ id: string; home: boolean }>`
      SELECT id, connector_id = ${connectorId} AS home FROM bots WHERE connector_id = ${connectorId}
        OR id IN (SELECT bot_id FROM bot_turns WHERE connector_id = ${connectorId} AND stop_owed)`
    yield* Effect.forEach(
      rows,
      (r) =>
        Effect.gen(function* () {
          if (up && r.home)
            yield* conversations
              .markAllDelivered(r.id)
              .pipe(Effect.catchCause((cause) => Effect.logError("bot catch-up failed", cause)))
          yield* (
            up ? client(r.id).ConnectorUp({ connectorId }) : client(r.id).ConnectorDown({ connectorId, forGood })
          ).pipe(Effect.ignoreCause)
        }),
      { concurrency: 5, discard: true },
    )
  }).pipe(Effect.ignoreCause)

/** The connector said hello: it is online, and its Bots start waiting turns. */
export const goOnline = (connectorId: ConnectorId) =>
  Effect.gen(function* () {
    const registry = yield* ConnectorRegistry
    // It dialled in again before its old socket was seen to close: its Bots' turns lost their follower all the same.
    if (yield* registry.isOnline(connectorId)) yield* tellBots(connectorId, false)
    const session = yield* registry.register(connectorId)
    yield* tellBots(connectorId, true)
    // Behind the hello: it may send many commands, which wait for this session's command stream.
    yield* Effect.forkDetach((yield* T3Hiding).sync(connectorId))
    yield* Effect.forkDetach((yield* BotConsent).nameProviders(connectorId))
    return session
  })

/** The socket closed. Only the connector's current session going away takes its Bots offline. */
export const goOffline = (session: ConnectorSession) =>
  Effect.gen(function* () {
    if (yield* (yield* ConnectorRegistry).unregister(session)) yield* tellBots(session.connectorId, false)
  })

/** The owner revoked the computer: its Bots are off. */
export const wentOffline = (connectorId: ConnectorId) => tellBots(connectorId, false, true)

/** A Bot was just created on a computer that may already be online. */
export const syncBot = (connectorId: ConnectorId) =>
  Effect.gen(function* () {
    if (yield* (yield* ConnectorRegistry).isOnline(connectorId)) yield* tellBots(connectorId, true)
  })
