import type { ConnectionId } from "@nawah/contracts"
import { Effect, Exit, Fiber, Scope } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { sha256 } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { ConnectionService } from "./ConnectionService.ts"
import { OutsideInbox } from "./OutsideInbox.ts"
import { getUpdates } from "./telegramApi.ts"

/** How long Telegram may hold one getUpdates open. */
const LONG_POLL_SECONDS = 25

/**
 * One round for a Telegram Connection: the updates since its offset, each text message stored through
 * `OutsideInbox` (a Telegram chat is one contact and one Thread), then the offset moves past them. Answers how many
 * updates it read, or -1 when Telegram failed (recorded as the Connection's `lastError`).
 */
export const pollOnce = Effect.fn("TelegramPoller.pollOnce")(function* (
  connectionId: string,
  timeoutSeconds: number = LONG_POLL_SECONDS,
) {
  const sql = yield* SqlClient.SqlClient
  const connections = yield* ConnectionService
  const inbox = yield* OutsideInbox
  const c = yield* connections.row(connectionId)
  if (!c || c.kind !== "telegram" || !c.enabled || c.secret === null) return 0
  const updates = yield* getUpdates(c.secret, c.pollOffset, timeoutSeconds).pipe(
    Effect.catch((e) => connections.setError(c.id, `Telegram: ${e.reason}`).pipe(Effect.as(null))),
  )
  if (updates === null) return -1
  for (const u of updates) {
    const m = u.message
    const text = m?.text ?? m?.caption ?? ""
    if (m && text.trim() !== "" && !m.from?.is_bot) {
      const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ")
      yield* inbox
        .receive(c.id as ConnectionId, {
          externalId: String(m.chat.id),
          address: m.from?.username ? `@${m.from.username}` : name || `Telegram ${m.chat.id}`,
          name: name || (m.from?.username ?? "Telegram user"),
          text,
          threadKey: `chat:${m.chat.id}`,
          externalMessageId: `tg:${u.update_id}`,
        })
        .pipe(Effect.catchCause((cause) => Effect.logWarning("A Telegram message couldn't be stored", cause)))
    }
    yield* sql`UPDATE connections SET poll_offset = GREATEST(poll_offset, ${u.update_id + 1}) WHERE id = ${c.id}`.pipe(
      Effect.orDie,
    )
  }
  yield* connections.setError(c.id, null)
  return updates.length
})

/** Polls one Connection until interrupted; a failure waits half a minute before the next try. */
const pollForever = (connectionId: string) =>
  pollOnce(connectionId).pipe(
    Effect.catchCause((cause) => Effect.logWarning("Telegram poll failed", cause).pipe(Effect.as(-1))),
    Effect.flatMap((n) => Effect.sleep(n < 0 ? "30 seconds" : "1 second")),
    Effect.forever,
  )

/**
 * A polling fiber for each enabled Telegram Connection, a new one when its token changed, none for a deleted or
 * disabled one. Checked when a Connection changes on this server and every 30 minutes (a change on another runner).
 * Runs as a cluster singleton, so a bot token is polled once (Telegram allows one poller).
 */
const supervise = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const workspace = yield* Workspace
  if (!(yield* OwnerSettingsRef).rules.connections) return
  const connections = yield* ConnectionService
  const scope = yield* Scope.make()
  const running = new Map<string, { key: string; fiber: Fiber.Fiber<unknown, unknown> }>()
  const round = Effect.gen(function* () {
    const rows = yield* sql<{ id: string; secret: string }>`
      SELECT id, secret FROM connections WHERE kind = 'telegram' AND enabled AND secret IS NOT NULL
        AND ${workspace.groupShown(sql`group_id`)}`
    const want = new Map(rows.map((r) => [r.id, sha256(r.secret)]))
    for (const [id, run] of running)
      if (want.get(id) !== run.key) {
        running.delete(id)
        yield* Fiber.interrupt(run.fiber)
      }
    for (const [id, key] of want)
      if (!running.has(id)) running.set(id, { key, fiber: yield* pollForever(id).pipe(Effect.forkIn(scope)) })
  })
  yield* round.pipe(
    Effect.catchCause((cause) => Effect.logError("Telegram poller round failed", cause)),
    Effect.andThen(Effect.race(connections.awaitChange, Effect.sleep("30 minutes"))),
    Effect.forever,
    Effect.ensuring(Scope.close(scope, Exit.void)),
  )
})

export const TelegramPoller = Singleton.make("TelegramPoller", supervise)
