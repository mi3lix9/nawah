import { it } from "@effect/vitest"
import { CAPABILITY_HIDE_THREADS, type ConnectorCommand, type TurnEvent, type TurnId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld, setCapabilities, until, waitFor } from "../../test/bots.ts"
import { send, TestApp } from "../../test/support.ts"
import { BotService } from "./BotService.ts"
import { T3Hiding } from "./T3Hiding.ts"

const done = (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text: "ok" })
type Hide = Extract<ConnectorCommand, { _tag: "HideThreads" }>
const hides = (commands: ReadonlyArray<ConnectorCommand>) =>
  commands
    .filter((c): c is Hide => c._tag === "HideThreads")
    .map((c) => ({ ids: [...c.t3ThreadIds].sort(), hidden: c.hidden }))
const synced = (botId: string) =>
  Effect.flatMap(
    Effect.service(SqlClient.SqlClient),
    (sql) => sql<{ synced: boolean }>`SELECT t3_hidden_synced AS synced FROM bots WHERE id = ${botId}`,
  ).pipe(Effect.map((rows) => rows[0]?.synced))

it.layer(TestApp, { timeout: 120_000 })("T3Hiding", (it) => {
  it.effect("a Bot's turns ask to hide their T3 thread by default; turned off, the next one doesn't", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      expect(bot.hideInT3).toBe(true)
      yield* send(owner.id, chat.id, "one")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(fake.starts()[0]).toMatchObject({ hideInT3: true })
      yield* fake.emit(bot.id, done)

      const off = yield* (yield* BotService).update(owner.id, bot.id, { hideInT3: false })
      expect(off.hideInT3).toBe(false)
      yield* send(owner.id, chat.id, "two")
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(fake.starts()[1]).toMatchObject({ hideInT3: false })
    }),
  )

  it.effect("old threads are hidden once on a computer that can, shown again when turned off, and twice is safe", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake, connectorId } = yield* botWorld()
      const hiding = yield* T3Hiding
      yield* send(owner.id, chat.id, "one")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, done)
      const sql = yield* SqlClient.SqlClient
      yield* waitFor(
        sql<{ id: string | null }>`SELECT t3_thread_id AS id FROM bot_turns WHERE bot_id = ${bot.id}`,
        (rows) => rows.length === 1 && rows[0]!.id !== null,
      )

      // A computer that can't tag threads is never asked.
      yield* hiding.sync(connectorId)
      expect(hides(fake.commands)).toEqual([])
      expect(yield* synced(bot.id)).toBe(false)

      yield* setCapabilities(connectorId, [CAPABILITY_HIDE_THREADS])
      yield* hiding.sync(connectorId)
      expect(hides(fake.commands)).toEqual([{ ids: ["t3-thread-1"], hidden: true }])
      expect(yield* synced(bot.id)).toBe(true)
      // Done: the next round asks nothing.
      yield* hiding.sync(connectorId)
      expect(hides(fake.commands)).toHaveLength(1)

      const bots = yield* BotService
      yield* bots.update(owner.id, bot.id, { hideInT3: false })
      expect(yield* synced(bot.id)).toBe(false)
      yield* hiding.sync(connectorId)
      expect(hides(fake.commands).at(-1)).toEqual({ ids: ["t3-thread-1"], hidden: false })
      // Saving the same value again asks nothing more.
      yield* bots.update(owner.id, bot.id, { hideInT3: false, paused: false })
      expect(yield* synced(bot.id)).toBe(true)
    }),
  )

  it.effect("a computer that is off is asked nothing, and its Bots stay to do", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake, connectorId } = yield* botWorld()
      const hiding = yield* T3Hiding
      yield* setCapabilities(connectorId, [CAPABILITY_HIDE_THREADS])
      yield* send(owner.id, chat.id, "one")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, done)
      const sql = yield* SqlClient.SqlClient
      yield* waitFor(
        sql<{ id: string | null }>`SELECT t3_thread_id AS id FROM bot_turns WHERE bot_id = ${bot.id}`,
        (rows) => rows[0]?.id != null,
      )
      yield* sql`UPDATE bots SET t3_hidden_synced = false WHERE id = ${bot.id}`
      yield* fake.drop
      yield* hiding.sync(connectorId)
      expect(hides(fake.commands)).toEqual([])
      expect(yield* synced(bot.id)).toBe(false)
    }),
  )
})
