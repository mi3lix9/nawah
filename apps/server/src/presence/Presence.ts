import {
  type ActiveRule,
  CustomStatus,
  findRule,
  evaluateRules,
  isPaused,
  manualHolds,
  Millis,
  nextRulesChange,
  ruleCustom,
  Status,
  type Presence as PresenceState,
} from "@nawah/contracts"
import { Effect, Schema } from "effect"
import { Entity } from "effect/cluster"
import { Rpc } from "effect/rpc"
import { SqlClient } from "effect/sql"
import { Semaphore } from "effect"
import { LiveEvents } from "../events/LiveEvents.ts"
import { PeopleService, toStatus } from "../people/PeopleService.ts"
import { inputOf, loadRulesData, type RulesData, stateOf } from "../status-rules/rulesData.ts"
import { asMember, asPerson, now } from "../util.ts"

export const ONLINE_WINDOW_MS = 60_000
export const SWEEP_EVERY = "5 seconds"

export const Presence = Entity.make("Presence", [
  Rpc.make("Heartbeat", { payload: { clientId: Schema.String, idle: Schema.Boolean } }),
  Rpc.make("Disconnect", { payload: { clientId: Schema.String } }),
  Rpc.make("SetStatus", { payload: { custom: Schema.NullOr(CustomStatus), dnd: Schema.Boolean }, success: Status }),
  /**
   * My status rules, places or pause changed (or the sweeper says one is due): reload them and re-evaluate.
   * `freezeUntil` (Pause): first turns the status as it is into a manual one that no rule is behind, then pauses the
   * rules until that time. The entity does both under its lock, so it freezes what the rules last set, not what
   * they would set once paused.
   * `quiet`: the caller tells my sessions itself, so a change of the active rule isn't announced twice.
   */
  Rpc.make("RulesChanged", { payload: { freezeUntil: Schema.NullOr(Millis), quiet: Schema.Boolean } }),
])

interface Client {
  seenAt: number
  idle: boolean
}

/** What I set by hand: it holds until `custom.until`, or (with none) until the rule that was active then changes. */
interface Manual {
  readonly custom: CustomStatus | null
  readonly dnd: boolean
  readonly heldRule: string | null
  /** Made by Pause from a status a rule set: it ends with the pause. */
  readonly frozen: boolean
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
    const [rulesRow] = yield* sql<{
      hasManual: boolean
      manualCustom: CustomStatus | null
      manualDnd: boolean
      manualHeldRule: string | null
      manualFrozen: boolean
      nextChangeAt: number | null
    }>`
      SELECT has_manual, manual_custom, manual_dnd, manual_held_rule, manual_frozen, next_change_at
      FROM person_rules WHERE person_id = ${personId}`.pipe(Effect.orDie)
    const clients = new Map<string, Client>()
    /** The status I set by hand; it wins until it ends (see `manualHolds`). */
    let manual: Manual | null = rulesRow?.hasManual
      ? {
          custom: rulesRow.manualCustom,
          dnd: rulesRow.manualDnd,
          heldRule: rulesRow.manualHeldRule,
          frozen: rulesRow.manualFrozen,
        }
      : null
    let storedManual = JSON.stringify(manual)
    let storedNext: number | null = rulesRow?.nextChangeAt ?? null
    let rules: RulesData = yield* loadRulesData(sql, personId).pipe(Effect.orDie)
    let active: ActiveRule | null = null
    let announcedRule: string | null = null
    /** The effective status, which is what others see: my manual status, else the active rule's, else nothing. */
    let dnd = saved?.dnd ?? false
    let custom: CustomStatus | null = saved?.custom ?? null
    /** The active rule shows me as Away while I'm online. */
    let away = false
    let lastSeenAt: number | null = saved?.lastSeenAt ?? null
    /** The last moment any client was active: what "last seen" shows once they are all gone. */
    let lastActiveAt = 0
    let published = JSON.stringify(["offline", dnd, custom])
    let derived: Exclude<PresenceState, "dnd"> = "offline"
    /** What viewers who may not see my presence were last told, so a change they can't tell isn't sent. */
    let publishedRounded = JSON.stringify(
      roundedView(toStatus({ personId, presence: "offline", dnd, custom, lastSeenAt }, 0, false)),
    )

    /** Which rule wins at `t`, whether my manual status still holds, and so the effective `custom`, `dnd` and `away`. */
    const evaluate = (t: number) => {
      active = evaluateRules(inputOf(rules, t))
      if (manual) {
        if (manual.frozen && !isPaused(rules.pausedUntil, t)) manual = null
        else {
          // The clear-after time ends only the custom text: Do not disturb stays until the rules take over.
          if (manual.custom?.until !== undefined && manual.custom.until <= t) manual = { ...manual, custom: null }
          if (!manualHolds(manual, active, t)) manual = null
        }
      }
      away = false
      if (manual) {
        custom = manual.custom
        dnd = manual.dnd
      } else if (active) {
        const rule = findRule(rules.groups, active.ruleId)?.rule
        custom = rule ? ruleCustom(rule) : null
        dnd = rule?.set.dnd ?? false
        away = rule?.set.away ?? false
      } else {
        custom = null
        dnd = false
      }
    }

    /** Evaluate, then (only on a real change) store and publish `PresenceChanged`; returns my status. */
    const settle = (t: number, quiet: boolean) =>
      Effect.gen(function* () {
        for (const [id, c] of clients) if (t - c.seenAt >= ONLINE_WINDOW_MS) clients.delete(id)
        const before = derived
        derived = derivePresence(clients.values(), t)
        evaluate(t)
        const shown: Exclude<PresenceState, "dnd"> = away && derived === "online" ? "away" : derived
        // Going offline stamps "last seen" with the last moment they were active.
        if (before !== "offline" && derived === "offline") {
          lastSeenAt = lastActiveAt > 0 ? lastActiveAt : t
          yield* sql`UPDATE people SET last_seen_at = ${lastSeenAt} WHERE id = ${personId}`
        }
        const key = JSON.stringify([shown, dnd, custom])
        if (key !== published) {
          published = key
          yield* sql`
            INSERT INTO person_status (person_id, presence, dnd, custom) VALUES (${personId}, ${shown}, ${dnd}, ${custom === null ? null : JSON.stringify(custom)}::jsonb)
            ON CONFLICT (person_id) DO UPDATE SET presence = EXCLUDED.presence, dnd = EXCLUDED.dnd, custom = EXCLUDED.custom`
          // Two queries find the audience, grouped by what each viewer may see; one event goes to each group.
          const { full, rounded } = yield* people.audience(personId)
          const row = { personId, presence: shown, dnd, custom, lastSeenAt }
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
        // The manual status and the wake-up time are kept for the next start and for the sweeper. After the status
        // itself: if this is cut short, the next evaluation still finds a difference to fix.
        const manualKey = JSON.stringify(manual)
        const next = nextWake(t)
        if (manualKey !== storedManual || next !== storedNext) {
          storedManual = manualKey
          storedNext = next
          yield* sql`
            INSERT INTO person_rules (person_id, has_manual, manual_custom, manual_dnd, manual_held_rule, manual_frozen, next_change_at)
            VALUES (${personId}, ${manual !== null}, ${manual?.custom ? JSON.stringify(manual.custom) : null}::jsonb,
              ${manual?.dnd ?? false}, ${manual?.heldRule ?? null}, ${manual?.frozen ?? false}, ${next})
            ON CONFLICT (person_id) DO UPDATE SET has_manual = EXCLUDED.has_manual, manual_custom = EXCLUDED.manual_custom,
              manual_dnd = EXCLUDED.manual_dnd, manual_held_rule = EXCLUDED.manual_held_rule,
              manual_frozen = EXCLUDED.manual_frozen, next_change_at = EXCLUDED.next_change_at`
        }
        // Only I get to know which rule is behind my status.
        const ruleNow = active?.ruleId ?? null
        if (ruleNow !== announcedRule) {
          announcedRule = ruleNow
          if (!quiet)
            yield* events.publish([personId], { _tag: "StatusRulesChanged", state: stateOf(rules, active, t) })
        }
        return toStatus({ personId, presence: shown, dnd, custom, lastSeenAt }, t)
      })

    /** When the sweeper must wake me: the next rule edge or the end of my manual status's clear-after time. */
    const nextWake = (t: number): number | null => {
      const until = manual?.custom?.until
      const edge = nextRulesChange(inputOf(rules, t))
      const mine = until !== undefined && until > t ? until : null
      return edge === null ? mine : mine === null ? edge : Math.min(edge, mine)
    }

    /**
     * `body` runs inside the lock, then the status settles; one change at a time. Not interruptible: an entity put to
     * sleep in the middle would leave the stored status and the stored rule state out of step, with nothing to wake
     * it again.
     */
    const recompute = (body?: (t: number) => Effect.Effect<void>, quiet = false) =>
      Effect.uninterruptible(
        Effect.gen(function* () {
          const t = yield* now
          if (body) yield* body(t)
          return yield* settle(t, quiet)
        }),
      ).pipe(lock.withPermits(1), Effect.orDie)

    // After a restart (or a wake-up) the rules may have moved on while nobody was looking.
    yield* recompute(undefined, true)

    // Timeouts and "clear after" need a clock tick, not a client message.
    yield* Effect.sleep(SWEEP_EVERY).pipe(Effect.andThen(recompute()), Effect.forever, Effect.forkScoped)

    return Presence.of({
      Heartbeat: ({ payload }) =>
        Effect.gen(function* () {
          const t = yield* now
          clients.set(payload.clientId, { seenAt: t, idle: payload.idle })
          lastActiveAt = t
          yield* recompute()
        }),
      Disconnect: ({ payload }) =>
        Effect.gen(function* () {
          if (clients.delete(payload.clientId)) lastActiveAt = yield* now
          yield* recompute()
        }),
      SetStatus: ({ payload }) =>
        recompute((t) =>
          Effect.sync(() => {
            // Which rule wins is checked first, so the status I set is held against that rule.
            evaluate(t)
            manual = { custom: payload.custom, dnd: payload.dnd, heldRule: active?.ruleId ?? null, frozen: false }
          }),
        ),
      RulesChanged: ({ payload }) =>
        recompute(
          (t) =>
            Effect.gen(function* () {
              if (payload.freezeUntil !== null) {
                // Pause: the status as it is now, under the rules as they were, becomes one nothing is behind.
                evaluate(t)
                manual = manual ? { ...manual, heldRule: null } : { custom, dnd, heldRule: null, frozen: true }
                yield* sql`
                INSERT INTO person_rules (person_id, paused_until) VALUES (${personId}, ${payload.freezeUntil})
                ON CONFLICT (person_id) DO UPDATE SET paused_until = EXCLUDED.paused_until`.pipe(Effect.orDie)
              }
              rules = yield* loadRulesData(sql, personId).pipe(Effect.orDie)
            }),
          payload.quiet,
        ).pipe(Effect.asVoid),
    })
  }),
  { maxIdleTime: "10 minutes" },
)
