import { CustomStatus, Status, type Presence as PresenceState } from "@nawah/contracts"
import { Effect, Schema } from "effect"
import { Entity } from "effect/cluster"
import { Rpc } from "effect/rpc"
import { SqlClient } from "effect/sql"
import { Semaphore } from "effect"
import { LiveEvents } from "../events/LiveEvents.ts"
import { PeopleService, toStatus } from "../people/PeopleService.ts"
import { asMember, asPerson, now } from "../util.ts"

export const ONLINE_WINDOW_MS = 60_000
export const SWEEP_EVERY = "5 seconds"

export const Presence = Entity.make("Presence", [
  Rpc.make("Heartbeat", { payload: { clientId: Schema.String, idle: Schema.Boolean } }),
  Rpc.make("Disconnect", { payload: { clientId: Schema.String } }),
  Rpc.make("SetStatus", { payload: { custom: Schema.NullOr(CustomStatus), dnd: Schema.Boolean }, success: Status }),
])

interface Client {
  seenAt: number
  idle: boolean
}

/** Online while any client sent a heartbeat in the last 60 s, away while all of those are idle (SPEC §8.3). */
export const derivePresence = (clients: Iterable<Client>, t: number): Exclude<PresenceState, "dnd"> => {
  const live = [...clients].filter((c) => t - c.seenAt < ONLINE_WINDOW_MS)
  return live.length === 0 ? "offline" : live.every((c) => c.idle) ? "away" : "online"
}

export const PresenceEntityLayer = Presence.toLayer(
  Effect.gen(function* () {
    const address = yield* Entity.CurrentAddress
    const personId = asPerson(address.entityId)
    const sql = yield* SqlClient.SqlClient
    const events = yield* LiveEvents
    const people = yield* PeopleService
    const lock = Semaphore.makeUnsafe(1)

    const [saved] = yield* sql<{ dnd: boolean; custom: CustomStatus | null }>`
      SELECT dnd, custom FROM person_status WHERE person_id = ${personId}`.pipe(Effect.orDie)
    const clients = new Map<string, Client>()
    let dnd = saved?.dnd ?? false
    let custom: CustomStatus | null = saved?.custom ?? null
    let published = JSON.stringify(["offline", dnd, custom])
    let derived: Exclude<PresenceState, "dnd"> = "offline"

    /** Recompute and, only on a real change, store and publish `PresenceChanged`. */
    const recompute = Effect.gen(function* () {
      const t = yield* now
      for (const [id, c] of clients) if (t - c.seenAt >= ONLINE_WINDOW_MS) clients.delete(id)
      derived = derivePresence(clients.values(), t)
      if (custom?.until !== undefined && custom.until <= t) custom = null
      const key = JSON.stringify([derived, dnd, custom])
      if (key !== published) {
        published = key
        yield* sql`
          INSERT INTO person_status (person_id, presence, dnd, custom) VALUES (${personId}, ${derived}, ${dnd}, ${custom === null ? null : JSON.stringify(custom)}::jsonb)
          ON CONFLICT (person_id) DO UPDATE SET presence = EXCLUDED.presence, dnd = EXCLUDED.dnd, custom = EXCLUDED.custom`
        const status = toStatus({ personId, presence: derived, dnd, custom }, t)
        yield* events.publish(yield* people.audience(personId), {
          _tag: "PresenceChanged",
          memberId: asMember(personId),
          presence: status.presence,
          dnd,
          custom: status.custom,
        })
      }
      return toStatus({ personId, presence: derived, dnd, custom }, t)
    }).pipe(lock.withPermits(1), Effect.orDie)

    // Timeouts and "clear after" need a clock tick, not a client message.
    yield* Effect.sleep(SWEEP_EVERY).pipe(Effect.andThen(recompute), Effect.forever, Effect.forkScoped)

    return Presence.of({
      Heartbeat: ({ payload }) =>
        Effect.gen(function* () {
          clients.set(payload.clientId, { seenAt: yield* now, idle: payload.idle })
          yield* recompute
        }),
      Disconnect: ({ payload }) =>
        Effect.suspend(() => {
          clients.delete(payload.clientId)
          return recompute
        }).pipe(Effect.asVoid),
      SetStatus: ({ payload }) =>
        Effect.suspend(() => {
          dnd = payload.dnd
          custom = payload.custom
          return recompute
        }),
    })
  }),
  { maxIdleTime: "10 minutes" },
)
