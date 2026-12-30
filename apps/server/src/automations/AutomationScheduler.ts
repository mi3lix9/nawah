import {
  AutomationTrigger,
  ScheduleWindow,
  type AutomationId,
  type AutomationRunId,
  type BotId,
} from "@nawah/contracts"
import { Duration, Effect, Schema } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { Bot } from "../bots/Bot.ts"
import { TeamRunService } from "../teams/TeamRunService.ts"
import { newId, now } from "../util.ts"
import { mayReadMessage } from "../consent/mayRead.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { fold, inActiveHours, nextOpen, reasonOf, SKIP_UNREAD } from "./schedule.ts"

export const SCHEDULER_EVERY = Duration.seconds(15)
const BATCH = 100
/** A run handed on that no entity took (the call was lost) is handed on again after this long. */
const REDISPATCH_AFTER_MS = 5 * 60_000
const DEFAULT_IDLE_MINUTES = 60

const decodeWhen = Schema.decodeUnknownSync(AutomationTrigger)
const decodeWindow = Schema.decodeUnknownSync(Schema.NullOr(ScheduleWindow))

/**
 * Claims the automations whose time has come (`next_at <= now`, `FOR UPDATE SKIP LOCKED`, so two schedulers never
 * take one row) and queues one run each. Every tick missed since folds into that one run (`late`). A repeat outside
 * its active hours moves on to when they open, without a run. A previous run still waiting for the computer takes
 * the new tick in (it is marked late) instead of a second run. While a Bot's owner is out of the workspace its
 * automations wait, and catch up like any missed tick when they are back. Returns how many runs it queued.
 */
export const claimDue = Effect.fn("AutomationScheduler.claimDue")(function* () {
  const sql = yield* SqlClient.SqlClient
  const workspace = yield* Workspace
  const t = yield* now
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      const due = yield* sql<{
        id: string
        botId: string
        whenJson: string
        activeHours: string | null
        timeZone: string
        nextAt: number
        silentStreak: number
      }>`
        SELECT id, bot_id, when_json::text AS when_json, active_hours::text AS active_hours, time_zone, next_at, silent_streak
        FROM automations WHERE enabled AND next_at IS NOT NULL AND next_at <= ${t}
          AND ${workspace.mayAct(sql`(SELECT b.owner_id FROM bots b WHERE b.id = automations.bot_id)`, t)}
        ORDER BY next_at LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`
      let queued = 0
      for (const a of due) {
        const when = decodeWhen(JSON.parse(a.whenJson))
        const window = decodeWindow(a.activeHours === null ? null : JSON.parse(a.activeHours))
        const f = fold(when, a.nextAt, t, a.timeZone, a.silentStreak)
        const repeat = when._tag === "interval" || when._tag === "check-in"
        if (repeat && !inActiveHours(window, t, a.timeZone)) {
          const open = nextOpen(window, f.nextAt ?? t, a.timeZone)
          yield* sql`UPDATE automations SET next_at = ${open ?? f.nextAt} WHERE id = ${a.id}`
          continue
        }
        const once = f.nextAt === null
        yield* sql`
          UPDATE automations SET next_at = ${f.nextAt}, enabled = enabled AND NOT ${once} WHERE id = ${a.id}`
        const [waiting] = yield* sql<{ id: string }>`
          UPDATE automation_runs SET late = late OR ${f.late}
          WHERE id = (SELECT id FROM automation_runs WHERE automation_id = ${a.id} AND outcome = 'queued'
                      ORDER BY started_at DESC LIMIT 1)
          RETURNING id`
        if (waiting) continue
        const reason = f.ticks > 1 ? `${reasonOf(when)} (${f.ticks} missed)` : reasonOf(when)
        yield* sql`
          INSERT INTO automation_runs (id, automation_id, bot_id, outcome, reason, late, due_at, started_at)
          VALUES (${newId("ar")}, ${a.id}, ${a.botId}, 'queued', ${reason}, ${f.late}, ${f.dueAt}, ${t})`
        queued++
      }
      return queued
    }),
  )
}, Effect.orDie)

/**
 * `no-reply` events: a top-level message from a person in a watched room that no other person answered for
 * `idleMinutes` (looked at within a day after that, once per Thread).
 */
export const checkNoReply = Effect.fn("AutomationScheduler.checkNoReply")(function* () {
  const sql = yield* SqlClient.SqlClient
  const workspace = yield* Workspace
  const t = yield* now
  const rows = yield* sql<{
    id: string
    botId: string
    rootId: string
    conversationId: string
    body: string
    mayRead: boolean
  }>`
    SELECT a.id, a.bot_id, m.id AS root_id, m.conversation_id, m.body, ${mayReadMessage(sql, sql`a.bot_id`)} AS may_read
    FROM automations a
    JOIN rooms r ON r.group_id = a.when_json ->> 'groupId'
                AND (a.when_json ->> 'roomId' IS NULL OR r.id = a.when_json ->> 'roomId')
    JOIN participants p ON p.conversation_id = r.conversation_id AND p.member_id = a.bot_id
    -- The Bot's owner must see the room too (participants follow ViewRoom).
    JOIN bots b ON b.id = a.bot_id
    JOIN participants po ON po.conversation_id = r.conversation_id AND po.member_id = b.owner_id
    JOIN messages m ON m.conversation_id = r.conversation_id
    WHERE a.enabled AND a.when_json ->> '_tag' = 'event' AND a.when_json ->> 'event' = 'no-reply'
      AND ${workspace.groupShown(sql`r.group_id`)}
      AND m.thread_root_id IS NULL AND m.deleted_at IS NULL AND m.thread_closed_at IS NULL
      AND m.kind = 'text' AND m.author_id LIKE 'p\\_%' AND m.created_at > a.created_at
      AND m.created_at <= ${t} - COALESCE((a.when_json ->> 'idleMinutes')::int, ${DEFAULT_IDLE_MINUTES}) * 60000
      AND m.created_at > ${t} - COALESCE((a.when_json ->> 'idleMinutes')::int, ${DEFAULT_IDLE_MINUTES}) * 60000 - 86400000
      AND NOT EXISTS (SELECT 1 FROM messages x WHERE x.thread_root_id = m.id AND x.deleted_at IS NULL
                        AND x.author_id LIKE 'p\\_%' AND x.author_id <> m.author_id)
      AND NOT EXISTS (SELECT 1 FROM automation_runs ar WHERE ar.automation_id = a.id AND ar.event_key = m.id)
    LIMIT ${BATCH}`
  for (const r of rows)
    yield* sql`
      INSERT INTO automation_runs (id, automation_id, bot_id, outcome, reason, payload, place_conversation_id,
                                   place_thread_root_id, event_key, due_at, started_at, ended_at, summary)
      VALUES (${newId("ar")}, ${r.id}, ${r.botId}, ${r.mayRead ? "queued" : "skipped"}, 'No reply',
              ${r.mayRead ? r.body.slice(0, 8000) : null}, ${r.conversationId}, ${r.rootId}, ${r.rootId}, ${t}, ${t},
              ${r.mayRead ? null : t}, ${r.mayRead ? null : SKIP_UNREAD})
      ON CONFLICT DO NOTHING`
  return rows.length
}, Effect.orDie)

/**
 * Hands queued runs to their Bot entities (`Bot.Wake`), each once: the row is marked in the same statement that
 * claims it. A run handed on that no entity took within REDISPATCH_AFTER_MS goes again. Built once with its
 * services, so a caller that queued a run (a webhook, "Run now", a new message) can hand it on at once.
 */
export const makeDispatch = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const client = yield* Bot.client
  return Effect.gen(function* () {
    const t = yield* now
    const claimed = yield* sql<{ id: string; automationId: string; botId: string; reason: string }>`
      UPDATE automation_runs SET dispatched_at = ${t}
      WHERE id IN (
        SELECT id FROM automation_runs
        WHERE outcome = 'queued' AND turn_id IS NULL
          AND (dispatched_at IS NULL OR dispatched_at < ${t - REDISPATCH_AFTER_MS})
        ORDER BY started_at LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)
      RETURNING id, automation_id, bot_id, reason`
    yield* Effect.forEach(
      claimed,
      (r) =>
        client(r.botId as BotId)
          .Wake({ automationId: r.automationId as AutomationId, runId: r.id as AutomationRunId, reason: r.reason })
          .pipe(Effect.catchCause((cause) => Effect.logError("waking a Bot for an automation failed", cause))),
      { discard: true, concurrency: 8 },
    )
    return claimed.length
  }).pipe(Effect.orDie, Effect.withSpan("AutomationScheduler.dispatch"))
})

/** Runs kept: everything from the last 30 days, and at least each automation's last 50. */
export const KEEP_RUNS = { days: 30, last: 50 }
const PRUNE_EVERY_MS = 60 * 60_000

/** Deletes ended runs past KEEP_RUNS. Returns how many went. */
export const pruneRuns = Effect.fn("AutomationScheduler.pruneRuns")(function* () {
  const sql = yield* SqlClient.SqlClient
  const t = yield* now
  const gone = yield* sql`
    DELETE FROM automation_runs r
    WHERE r.ended_at IS NOT NULL AND r.started_at < ${t - KEEP_RUNS.days * 86_400_000}
      AND r.id NOT IN (SELECT x.id FROM automation_runs x WHERE x.automation_id = r.automation_id
                       ORDER BY x.started_at DESC, x.id DESC LIMIT ${KEEP_RUNS.last})
    RETURNING r.id`
  return gone.length
}, Effect.orDie)

/** When this runner last pruned; once an hour is plenty. */
let lastPrune = Number.NEGATIVE_INFINITY

/**
 * One round: clock triggers, `no-reply` events, then everything queued (webhooks, Group events, "Run now" too). And the
 * requests between Bots that nothing else would close.
 */
export const schedulerRound = Effect.gen(function* () {
  const dispatch = yield* makeDispatch
  const teams = yield* TeamRunService
  const client = yield* Bot.client
  yield* claimDue()
  yield* checkNoReply()
  yield* dispatch
  yield* Effect.forEach(
    yield* teams.sweep,
    ({ botId, ...trigger }) => client(botId).Trigger(trigger).pipe(Effect.ignoreCause),
    { discard: true },
  )
  const t = yield* now
  if (t - lastPrune >= PRUNE_EVERY_MS) {
    lastPrune = t
    yield* pruneRuns()
  }
})

/**
 * A pause on the real clock, interruptible. The scheduler's cadence is wall time on purpose: under a TestClock an
 * `Effect.sleep` loop is woken step by step through every jump (a 25-hour `adjust` ran thousands of rounds and
 * starved other tests). Tests call `schedulerRound` themselves.
 */
const pause = (ms: number) =>
  Effect.callback<void>((resume) => {
    const timer = setTimeout(() => resume(Effect.void), ms)
    return Effect.sync(() => clearTimeout(timer))
  })

/** A round now and then every 15 s. A failed round is logged and tried again. */
const every = <E, R>(round: Effect.Effect<unknown, E, R>) =>
  round.pipe(
    Effect.catchCause((cause) => Effect.logError("automation scheduler round failed", cause)),
    Effect.andThen(pause(Duration.toMillis(SCHEDULER_EVERY))),
    Effect.forever,
  )

/** On whichever runner owns the singleton. */
export const AutomationScheduler = Singleton.make("AutomationScheduler", every(schedulerRound))
