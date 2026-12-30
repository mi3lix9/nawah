import type { GroupEventKind } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { mayReadMessage } from "../consent/mayRead.ts"
import { newId, now } from "../util.ts"
import { SKIP_UNREAD } from "./schedule.ts"

// Group events for automations (specs/bot-platform/SPEC.md §3 "Group events"). A plain SQL function, not a service,
// so the services that see the events (messages, joins, threads, tags) need no new dependency: it only queues runs,
// and the scheduler (or the caller, when it can reach the Bot entities) hands them on.

export interface GroupEvent {
  readonly groupId: string
  readonly event: GroupEventKind
  /** The room it happened in; null for a Group-wide event (a join). */
  readonly roomId: string | null
  readonly conversationId: string | null
  /** The Thread it happened in (or the new top-level message itself), for an `in-place` target. */
  readonly threadRootId: string | null
  /** For `tag-added`: the tag's id and name (the automation's `tag` may name either). */
  readonly tag?: { readonly id: string; readonly name: string }
  /** Why, in words: "Omar joined", "New message", "Thread closed". */
  readonly reason: string
  /** What goes into the prompt: the message, the Thread's title. */
  readonly payload: string | null
  /** A run with this key fires once per automation (a `no-reply` per Thread). */
  readonly eventKey?: string
}

/**
 * Queues a run for every enabled automation of a Bot in the Group that waits on this event (in this room, or any
 * room the Bot is in). Returns the new run ids. Never fails the caller's change: errors are logged.
 */
export const signalGroupEvent = (sql: SqlClient.SqlClient, ev: GroupEvent) =>
  Effect.gen(function* () {
    const t = yield* now
    const matches = yield* sql<{ id: string; botId: string; mayRead: boolean }>`
      SELECT a.id, a.bot_id, NOT EXISTS (SELECT 1 FROM messages m WHERE m.id = ${ev.threadRootId}
               AND NOT ${mayReadMessage(sql, sql`a.bot_id`)}) AS may_read
      FROM automations a
      WHERE a.enabled AND a.when_json ->> '_tag' = 'event' AND a.when_json ->> 'event' = ${ev.event}
        AND a.when_json ->> 'groupId' = ${ev.groupId}
        AND (a.when_json ->> 'roomId' IS NULL OR a.when_json ->> 'roomId' = ${ev.roomId})
        AND (a.when_json ->> 'tag' IS NULL OR a.when_json ->> 'tag' IN (${ev.tag?.id ?? ""}, ${ev.tag?.name ?? ""}))
        AND EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = ${ev.groupId} AND gm.member_id = a.bot_id)
        AND (${ev.conversationId}::text IS NULL OR EXISTS (
          SELECT 1 FROM participants p WHERE p.conversation_id = ${ev.conversationId} AND p.member_id = a.bot_id))
        -- The Bot's owner must still be in the Group and see the room (participants follow ViewRoom): what the
        -- Bot is told about the event, its owner could read too.
        AND EXISTS (SELECT 1 FROM group_members gm JOIN bots b ON b.owner_id = gm.member_id
                    WHERE b.id = a.bot_id AND gm.group_id = ${ev.groupId})
        AND (${ev.conversationId}::text IS NULL OR EXISTS (
          SELECT 1 FROM participants p JOIN bots b ON b.owner_id = p.member_id
          WHERE b.id = a.bot_id AND p.conversation_id = ${ev.conversationId}))`
    const ids: Array<string> = []
    for (const m of matches) {
      const id = newId("ar")
      const rows = yield* sql`
        INSERT INTO automation_runs (id, automation_id, bot_id, outcome, reason, payload, place_conversation_id,
                                     place_thread_root_id, event_key, due_at, started_at, ended_at, summary)
        VALUES (${id}, ${m.id}, ${m.botId}, ${m.mayRead ? "queued" : "skipped"}, ${ev.reason.slice(0, 200)},
                ${m.mayRead ? (ev.payload?.slice(0, 8000) ?? null) : null}, ${ev.conversationId}, ${ev.threadRootId},
                ${ev.eventKey ?? null}, ${t}, ${t}, ${m.mayRead ? null : t}, ${m.mayRead ? null : SKIP_UNREAD})
        ON CONFLICT DO NOTHING RETURNING id`
      if (rows.length > 0 && m.mayRead) ids.push(id)
    }
    return ids
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("queueing a Group event for automations failed", cause).pipe(Effect.as([] as Array<string>)),
    ),
  )
