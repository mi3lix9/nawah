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

it.effect("0012 keeps Bots that already exist on approval-required; new Bots default to auto", () =>
  Effect.gen(function* () {
    const url = yield* freshDb
    yield* migrate(url, Object.fromEntries(Object.entries(migrations).filter(([k]) => k < "0012")))
    const modes = yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO accounts (id, kind, handle, display_name) VALUES ('p_1', 'person', 'ann', 'Ann'), ('b_old', 'bot', 'old', 'Old'), ('b_new', 'bot', 'new', 'New')`
      yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES ('p_1', 'a@a.a', 'x', 1)`
      yield* sql`INSERT INTO connectors (id, owner_id, name, token_hash, created_at) VALUES ('k_1', 'p_1', 'laptop', 'h', 1)`
      yield* sql`INSERT INTO bots (id, owner_id, connector_id, t3_project_id, t3_project_name, reply_in, created_at)
                 VALUES ('b_old', 'p_1', 'k_1', 'p', 'proj', 'mention', 1)`
      yield* migrate(url, migrations)
      yield* sql`INSERT INTO bots (id, owner_id, connector_id, t3_project_id, t3_project_name, reply_in, created_at)
                 VALUES ('b_new', 'p_1', 'k_1', 'p', 'proj', 'mention', 2)`
      return yield* sql<{ id: string; mode: string }>`SELECT id, runtime_mode AS mode FROM bots ORDER BY id`
    }).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })))
    expect(modes).toEqual([
      { id: "b_new", mode: "auto" },
      { id: "b_old", mode: "approval-required" },
    ])
  }),
)
