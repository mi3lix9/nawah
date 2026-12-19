import { BunServices } from "@effect/platform-bun"
import { PgClient, PgMigrator } from "@effect/sql-pg"
import { it } from "@effect/vitest"
import { Effect, Redacted } from "effect"
import { Migrator, SqlClient } from "effect/sql"
import { expect, inject } from "vitest"
import { migrations } from "./index.ts"

const freshDb = Effect.promise(async () => {
  const name = `m_${Math.random().toString(36).slice(2, 10)}`
  const admin = PgClient.layer({ url: Redacted.make(inject("pgUri")), maxConnections: 1 })
  await Effect.runPromise(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* sql.unsafe(`CREATE DATABASE ${name}`)
    }).pipe(Effect.provide(admin)),
  )
  const uri = new URL(inject("pgUri"))
  uri.pathname = `/${name}`
  return uri.toString()
})

const migrate = (url: string, record: Record<string, unknown>) =>
  PgMigrator.run({ loader: Migrator.fromRecord(record as never) }).pipe(
    Effect.provide(BunServices.layer),
    Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })),
  )

const before = Object.fromEntries(Object.entries(migrations).filter(([k]) => k < "0027"))
const upTo0027 = Object.fromEntries(Object.entries(migrations).filter(([k]) => k < "0028"))

it.effect(
  "0027 starts queued and running turns at the level their asker has: owner's turns owner, others' user",
  () =>
    Effect.gen(function* () {
      const url = yield* freshDb
      yield* migrate(url, before)
      const levels = yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        // The rows this test needs, without the tables behind their foreign keys.
        yield* sql`SET session_replication_role = replica`
        yield* sql`INSERT INTO bots (id, owner_id, connector_id, t3_project_id, t3_project_name, reply_in, created_at)
                   VALUES ('b_1', 'p_1', 'k_1', 'proj', 'Proj', 'mention', 1)`
        for (const [id, author, seq] of [
          ["m_1", "p_1", 1],
          ["m_2", "p_2", 2],
          ["m_3", "p_2", 3],
        ] as const)
          yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, body, created_at) VALUES (${id}, 'c_1', ${seq}, ${author}, 'hi', 1)`
        for (const [id, trigger, state] of [
          ["t_owner", "m_1", "running"],
          ["t_ben", "m_2", "queued"],
          ["t_done", "m_3", "completed"],
          ["t_gone", "m_missing", "queued"],
        ] as const)
          yield* sql`INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, state, started_at)
                     VALUES (${id}, 'b_1', 'c_1', ${trigger}, ${state}, 1)`

        yield* migrate(url, upTo0027)

        return yield* sql<{ id: string; level: string }>`SELECT id, level FROM bot_turns ORDER BY id`
      }).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })))
      // A finished turn keeps the default; the unknown trigger is treated as the owner's.
      expect(levels.map((l) => [l.id, l.level])).toEqual([
        ["t_ben", "user"],
        ["t_done", "owner"],
        ["t_gone", "owner"],
        ["t_owner", "owner"],
      ])
    }),
  { timeout: 120_000 },
)
