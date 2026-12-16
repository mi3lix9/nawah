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

const before = Object.fromEntries(Object.entries(migrations).filter(([k]) => k < "0006"))

it.effect("0006 moves people and Bots into accounts; a Bot that shares a person's handle gets a suffix", () =>
  Effect.gen(function* () {
    const url = yield* freshDb
    yield* migrate(url, before)
    const rows = yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO people (id, handle, display_name, avatar_color, email, password_hash, created_at)
                 VALUES ('p_1', 'ann', 'Ann', '#123456', 'a@a.a', 'x', 1)`
      yield* sql`INSERT INTO connectors (id, owner_id, name, token_hash, created_at) VALUES ('k_1', 'p_1', 'laptop', 'h', 1)`
      for (const [id, handle] of [
        ["b_0000abcd", "ann"],
        ["b_0000beef", "helper"],
      ])
        yield* sql`INSERT INTO bots (id, owner_id, handle, display_name, connector_id, t3_project_id, t3_project_name, reply_in, created_at)
                   VALUES (${id}, 'p_1', ${handle}, 'Bot', 'k_1', 'p', 'proj', 'mention', 1)`
      yield* migrate(url, migrations)
      return yield* sql<{
        id: string
        kind: string
        handle: string
        display_name: string
        avatar_color: string | null
      }>`
        SELECT id, kind, handle, display_name, avatar_color FROM accounts ORDER BY id`
    }).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })))
    expect(rows).toEqual([
      { id: "b_0000abcd", kind: "bot", handle: "ann_abcd", display_name: "Bot", avatar_color: null },
      { id: "b_0000beef", kind: "bot", handle: "helper", display_name: "Bot", avatar_color: null },
      { id: "p_1", kind: "person", handle: "ann", display_name: "Ann", avatar_color: "#123456" },
    ])
  }),
)
