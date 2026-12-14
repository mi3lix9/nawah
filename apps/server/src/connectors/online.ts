import type { ConnectorId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { Bot } from "../bots/Bot.ts"
import { ConnectorRegistry, type ConnectorSession } from "./ConnectorRegistry.ts"

/** Tells every Bot on a computer that it went up or down. A Bot that can't be reached is not our problem here. */
const tellBots = (connectorId: ConnectorId, up: boolean) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const client = yield* Bot.client
    const rows = yield* sql<{ id: string }>`SELECT id FROM bots WHERE connector_id = ${connectorId}`
    yield* Effect.forEach(
      rows,
      (r) => (up ? client(r.id).ConnectorUp() : client(r.id).ConnectorDown()).pipe(Effect.ignoreCause),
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
