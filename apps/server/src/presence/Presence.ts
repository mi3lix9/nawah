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

/** What a viewer who may not see my presence can tell apart: their view, which carries no time of its own. */
const roundedView = (s: Status) => [s.presence, s.dnd, s.custom, s.lastSeen]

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

    const [saved] = yield* sql<{ dnd: boolean; custom: CustomStatus | null; lastSeenAt: number | null }>`
      SELECT COALESCE(s.dnd, false) AS dnd, s.custom, p.last_seen_at
      FROM people p LEFT JOIN person_status s ON s.person_id = p.id WHERE p.id = ${personId}`.pipe(Effect.orDie)
    const clients = new Map<string, Client>()
    let dnd = saved?.dnd ?? false
    let custom: CustomStatus | null = saved?.custom ?? null
    let lastSeenAt: number | null = saved?.lastSeenAt ?? null
    /** The last moment any client was active: what "last seen" shows once they are all gone. */
    let lastActiveAt = 0
    let published = JSON.stringify(["offline", dnd, custom])
    let derived: Exclude<PresenceState, "dnd"> = "offline"
    /** What viewers who may not see my presence were last told, so a change they can't tell isn't sent. */
    let publishedRounded = JSON.stringify(
      roundedView(toStatus({ personId, presence: "offline", dnd, custom, lastSeenAt }, 0, false)),
    )

    /** Recompute and, only on a real change, store and publish `PresenceChanged`. */
    const recompute = Effect.gen(function* () {
      const t = yield* now
      for (const [id, c] of clients) if (t - c.seenAt >= ONLINE_WINDOW_MS) clients.delete(id)
      const before = derived
      derived = derivePresence(clients.values(), t)
      if (custom?.until !== undefined && custom.until <= t) custom = null
      // Going offline stamps "last seen" with the last moment they were active.
      if (before !== "offline" && derived === "offline") {
        lastSeenAt = lastActiveAt > 0 ? lastActiveAt : t
        yield* sql`UPDATE people SET last_seen_at = ${lastSeenAt} WHERE id = ${personId}`
      }
      const key = JSON.stringify([derived, dnd, custom])
      if (key !== published) {
        published = key
        yield* sql`
          INSERT INTO person_status (person_id, presence, dnd, custom) VALUES (${personId}, ${derived}, ${dnd}, ${custom === null ? null : JSON.stringify(custom)}::jsonb)
          ON CONFLICT (person_id) DO UPDATE SET presence = EXCLUDED.presence, dnd = EXCLUDED.dnd, custom = EXCLUDED.custom`
        // Two queries find the audience, grouped by what each viewer may see; one event goes to each group.
        const { full, rounded } = yield* people.audience(personId)
        const row = { personId, presence: derived, dnd, custom, lastSeenAt }
        const exact = toStatus(row, t)
        yield* events.publish(full, {
          _tag: "PresenceChanged",
          memberId: asMember(personId),
          presence: exact.presence,
          dnd,
          custom: exact.custom,
          lastSeen: exact.lastSeen,
        })
        const hidden = toStatus(row, t, false)
        const hiddenKey = JSON.stringify(roundedView(hidden))
        if (hiddenKey !== publishedRounded) {
          publishedRounded = hiddenKey
          yield* events.publish(rounded, {
            _tag: "PresenceChanged",
            memberId: asMember(personId),
            presence: hidden.presence,
            dnd: hidden.dnd,
            custom: hidden.custom,
            lastSeen: hidden.lastSeen,
          })
        }
      }
      return toStatus({ personId, presence: derived, dnd, custom, lastSeenAt }, t)
    }).pipe(lock.withPermits(1), Effect.orDie)

    // Timeouts and "clear after" need a clock tick, not a client message.
    yield* Effect.sleep(SWEEP_EVERY).pipe(Effect.andThen(recompute), Effect.forever, Effect.forkScoped)

    return Presence.of({
      Heartbeat: ({ payload }) =>
        Effect.gen(function* () {
          const t = yield* now
          clients.set(payload.clientId, { seenAt: t, idle: payload.idle })
          lastActiveAt = t
          yield* recompute
        }),
      Disconnect: ({ payload }) =>
        Effect.gen(function* () {
          if (clients.delete(payload.clientId)) lastActiveAt = yield* now
          yield* recompute
        }),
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
