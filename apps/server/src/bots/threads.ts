import {
  isOutsideMember,
  type AutomationId,
  type BotId,
  type ConnectorId,
  type ConversationId,
  type MessageId,
  type T3ThreadId,
  type TurnId,
} from "@nawah/contracts"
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

/**
 * The origins a T3 thread may mix. What an event or a webhook brings, and what the Bot answers to it, is for members:
 * an outside person never goes on there, nor the other way round. Nothing goes on in an `unknown` one.
 */
const KINDS: ReadonlyArray<ReadonlyArray<Origin>> = [
  ["person"],
  ["automation"],
  ["event", "webhook"],
  ["connection", "outside"],
]
const sameKind = (origin: Origin): ReadonlyArray<Origin> => KINDS.find((kind) => kind.includes(origin)) ?? []

/** A run that carries someone else's words: it always asks, and has neither notes nor owner-only tools. */
export const isThirdParty = (origin: Origin): boolean =>
  origin === "event" || origin === "webhook" || origin === "connection" || origin === "unknown"

/** Its answer may be for an outside person, wherever it runs: its tools are held to its Thread. */
export const facesOutside = (origin: Origin): boolean =>
  origin === "connection" || origin === "outside" || origin === "unknown"

/**
 * The outside person a turn answers: whoever asked, or whose Thread a turn with a stranger's words is in. It reads only
 * what they wrote or got (`receivedBy`). null: it answers members.
 */
export const contactOf = (turn: {
  readonly origin: Origin
  readonly askerId: string | null
  readonly rootAuthorId: string | null
}): string | null => {
  if (isOutsideMember(turn.askerId ?? "")) return turn.askerId
  return isThirdParty(turn.origin) && isOutsideMember(turn.rootAuthorId ?? "") ? turn.rootAuthorId : null
}

/** Internal notes are the members' alone: no turn that acts on a stranger's words reads them. */
export const readsInternal = (origin: Origin): boolean => origin === "person" || origin === "automation"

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
 * of the same kind (`KINDS`), and for anyone below the owner nothing of the owner's alone. One for outside people holds
 * one person's turns alone.
 */
export const threadFor = (
  sql: SqlClient.SqlClient,
  turn: {
    readonly botId: BotId
    readonly connectorId: ConnectorId
    readonly level: TurnLevel
    readonly origin: Origin
    /** `contactOf` it. */
    readonly contactId: string | null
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
  // A run that posts away from the outside person's Thread has no contact: it shares one only within its own Thread.
  const outside = turn.contactId !== null || facesOutside(turn.origin)
  return sql<{ t3ThreadId: T3ThreadId; named: boolean }>`
    SELECT x.t3_thread_id, x.named FROM (${candidates}) x
    WHERE NOT EXISTS (
      SELECT 1 FROM bot_turns o
      WHERE o.connector_id = ${turn.connectorId} AND o.t3_thread_id = x.t3_thread_id
        AND (o.moved_away OR NOT ${sql.in("o.origin", sameKind(turn.origin))}
          OR (o.saw_private AND ${turn.level !== "owner"})
          OR (${outside} AND ${turn.contactId ?? from.threadRootId}::text IS DISTINCT FROM (
            CASE WHEN o.asker_id LIKE 'x\\_%' THEN o.asker_id
              ELSE (SELECT CASE WHEN r.author_id LIKE 'x\\_%' THEN r.author_id ELSE r.id END
                    FROM messages r WHERE r.id = o.thread_root_id) END))))
    ORDER BY x.rank DESC, x.last DESC LIMIT 1`.pipe(
    Effect.map((rows) => rows[0] ?? null),
    Effect.orDie,
  )
}
