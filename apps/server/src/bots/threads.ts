import type { AutomationId, BotId, ConnectorId, ConversationId, MessageId, T3ThreadId, TurnId } from "@nawah/contracts"
import { Effect, Schema } from "effect"
import type { SqlClient } from "effect/sql"
import type { TurnLevel } from "../teams/limits.ts"

// Which T3 thread a turn goes on in (specs/bot-model/SPEC.md §2 "Who goes on in a T3 thread"). A T3 thread mixes all
// that was ever said in it, so this is decided here alone, as a turn starts, however it was woken.

/**
 * Whose words a turn acts on. What follows from a turn (after an Approval, a Bot it hands work to) keeps its origin.
 * - `person`: the owner or a member asked.
 * - `automation`: a run the owner set up (a schedule, "Run now"), with nobody watching.
 * - `event`, `webhook`, `connection`: a run woken by what someone else wrote.
 * - `outside`: an outside person asked.
 * - `unknown`: from before this was kept.
 */
export const Origin = Schema.Literals(["person", "automation", "event", "webhook", "connection", "outside", "unknown"])
export type Origin = typeof Origin.Type

const STRANGERS: ReadonlyArray<Origin> = ["event", "webhook", "connection", "outside"]

/** The origins a T3 thread may mix; nothing goes on in an `unknown` one. */
const sameKind = (origin: Origin): ReadonlyArray<Origin> =>
  origin === "person" || origin === "automation" ? [origin] : STRANGERS

/** A run that carries someone else's words: it always asks, and has neither notes nor owner-only tools. */
export const isThirdParty = (origin: Origin): boolean =>
  origin === "event" || origin === "webhook" || origin === "connection" || origin === "unknown"

/** Its answer is for an outside person. */
export const FACES_OUTSIDE: ReadonlyArray<Origin> = ["connection", "outside"]

/** It reads only what an outside person may: it answers one, or nothing says that it doesn't. */
export const readsAsOutsider = (origin: Origin): boolean => origin === "unknown" || FACES_OUTSIDE.includes(origin)

/** Internal notes are the members' alone: no turn that acts on a stranger's words reads them. */
export const readsInternal = (origin: Origin): boolean => origin === "person" || origin === "automation"

/** Of a message `m`: an outside person got it, or wrote it, or a member did; not an answer of the Bot's that never went out. */
export const outsiderGot = (sql: SqlClient.SqlClient, botId: BotId) => sql`
  (m.author_id <> ${botId} OR m.via IS NOT NULL OR EXISTS (
    SELECT 1 FROM bot_turns o WHERE o.id = m.bot_turn_id AND ${sql.in("o.origin", FACES_OUTSIDE)}))`

/** Whose notes from the last run an automation's run reads and replaces; null: runs that answer outside people keep none. */
export const scratchOf = (origin: Origin): "scratch" | "third_party_scratch" | null =>
  origin === "automation" ? "scratch" : origin === "event" || origin === "webhook" ? "third_party_scratch" : null

/** Where a turn's T3 thread may come from. */
export interface ThreadSource {
  readonly conversationId: ConversationId
  /** Its Nawah Thread; null: the main flow of a "single" Bot Chat. */
  readonly threadRootId: MessageId | null
  /** A follow-up: the turn it goes on from. */
  readonly follows: TurnId | null
  /** A run of an automation with `thread: "continue"`: the T3 thread of its earlier runs in this place, nothing else. */
  readonly automationId: AutomationId | null
}

/**
 * The T3 thread this turn goes on in, null for a new one. It must be on the turn's computer and project, hold only turns
 * of the same kind (people, automation runs, strangers), and for anyone below the owner nothing of the owner's alone.
 */
export const threadFor = (
  sql: SqlClient.SqlClient,
  turn: {
    readonly botId: BotId
    readonly connectorId: ConnectorId
    readonly level: TurnLevel
    readonly origin: Origin
  },
  from: ThreadSource,
) => {
  const mine = sql`t.bot_id = ${turn.botId} AND t.connector_id = ${turn.connectorId} AND t.t3_thread_id IS NOT NULL`
  const candidates =
    from.automationId !== null
      ? sql`
          SELECT t.t3_thread_id, 0 AS rank, max(t.id) AS last, true AS named
          FROM automation_runs r JOIN bot_turns t ON t.automation_run_id = r.id
            JOIN conversations tc ON tc.id = t.conversation_id JOIN conversations c ON c.id = ${from.conversationId}
          WHERE r.automation_id = ${from.automationId} AND ${mine}
            AND COALESCE(tc.group_id, tc.id) = COALESCE(c.group_id, c.id)
            -- Runs that answer outside people share one only within one person's Thread.
            AND (${turn.origin !== "connection"} OR t.thread_root_id = ${from.threadRootId})
          GROUP BY t.t3_thread_id`
      : sql`
          SELECT t.t3_thread_id, 1 AS rank, t.id AS last, true AS named FROM bot_turns t
          WHERE t.id = ${from.follows} AND ${mine}
          UNION ALL
          SELECT t.t3_thread_id, 0, max(t.id), bool_or(t.state = 'completed') FROM bot_turns t
          WHERE t.conversation_id = ${from.conversationId} AND t.thread_root_id = ${from.threadRootId} AND ${mine}
          GROUP BY t.t3_thread_id
          UNION ALL
          SELECT c.bot_t3_thread_id, 0, '', true FROM conversations c
          WHERE ${from.threadRootId === null} AND c.id = ${from.conversationId}
            AND EXISTS (SELECT 1 FROM bot_turns t WHERE t.t3_thread_id = c.bot_t3_thread_id AND ${mine})`
  return sql<{ t3ThreadId: T3ThreadId; named: boolean }>`
    SELECT x.t3_thread_id, x.named FROM (${candidates}) x
    WHERE NOT EXISTS (
      SELECT 1 FROM bot_turns o
      WHERE o.connector_id = ${turn.connectorId} AND o.t3_thread_id = x.t3_thread_id
        AND (o.moved_away OR NOT ${sql.in("o.origin", sameKind(turn.origin))}
          OR (o.saw_private AND ${turn.level !== "owner"})))
    ORDER BY x.rank DESC, x.last DESC LIMIT 1`.pipe(
    Effect.map((rows) => rows[0] ?? null),
    Effect.orDie,
  )
}
