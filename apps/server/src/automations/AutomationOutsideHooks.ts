import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { OutsideHooks, type OutsideMessage } from "../connections/OutsideHooks.ts"
import { newId, now } from "../util.ts"
import { makeDispatch } from "./AutomationScheduler.ts"

/**
 * Queues a run for every enabled `connection` automation of this Connection whose Bot is in the room, placed in the
 * contact's Thread (an `in-place` target answers there). Once per message: the run's event key is the message id, so
 * a resend of the same message queues nothing. A Bot `OutsideInbox` already woke for this message (the Thread's Bot
 * owner, or a member Bot that answers replies) answers through that turn: its automation doesn't run too.
 * Returns the new run ids.
 */
export const queueConnectionRuns = Effect.fn("AutomationOutsideHooks.queue")(function* (ev: OutsideMessage) {
  const sql = yield* SqlClient.SqlClient
  const t = yield* now
  const [contact] = yield* sql<{ name: string }>`SELECT name FROM outside_contacts WHERE id = ${ev.contactId}`
  const matches = yield* sql<{ id: string; botId: string }>`
    SELECT a.id, a.bot_id FROM automations a
    WHERE a.enabled AND a.when_json ->> '_tag' = 'connection' AND a.when_json ->> 'connectionId' = ${ev.connectionId}
      AND EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = ${ev.conversationId} AND p.member_id = a.bot_id)
    ORDER BY a.created_at, a.id`
  const woken = new Set<string>(ev.wokenBotIds)
  const reason = `New message from ${contact?.name ?? "someone"}`.slice(0, 200)
  const ids: Array<string> = []
  for (const m of matches) {
    if (woken.has(m.botId)) continue
    const id = newId("ar")
    const rows = yield* sql`
      INSERT INTO automation_runs (id, automation_id, bot_id, outcome, reason, payload, place_conversation_id,
                                   place_thread_root_id, event_key, due_at, started_at)
      VALUES (${id}, ${m.id}, ${m.botId}, 'queued', ${reason}, ${ev.message.body.slice(0, 8000)}, ${ev.conversationId},
              ${ev.rootMessageId}, ${ev.message.id}, ${t}, ${t})
      ON CONFLICT DO NOTHING RETURNING id`
    if (rows.length > 0) ids.push(id)
  }
  return ids
}, Effect.orDie)

/**
 * The live `OutsideHooks` (specs/bot-platform/SPEC.md §3, `connection` trigger): queues the runs and hands them to
 * their Bots at once instead of on the scheduler's next round. Never fails the message that came in.
 */
export const AutomationOutsideHooks = Layer.effect(
  OutsideHooks,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const dispatch = yield* makeDispatch
    return OutsideHooks.of({
      onOutsideMessage: (ev) =>
        queueConnectionRuns(ev).pipe(
          Effect.provideService(SqlClient.SqlClient, sql),
          Effect.flatMap((ids) => (ids.length === 0 ? Effect.void : dispatch.pipe(Effect.forkDetach, Effect.asVoid))),
          Effect.catchCause((cause) => Effect.logError("queueing a connection automation failed", cause)),
        ),
    })
  }),
)
