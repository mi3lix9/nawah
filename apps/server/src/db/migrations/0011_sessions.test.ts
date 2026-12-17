import { BunServices } from "@effect/platform-bun"
import { PgClient, PgMigrator } from "@effect/sql-pg"
import { it } from "@effect/vitest"
import { Effect, Redacted } from "effect"
import { Migrator, SqlClient } from "effect/sql"
import { expect, inject } from "vitest"
import { newId } from "../../util.ts"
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

it.effect("0011 gives sessions that already exist distinct ids and keeps them", () =>
  Effect.gen(function* () {
    const url = yield* freshDb
    const before = Object.fromEntries(Object.entries(migrations).filter(([k]) => k < "0011"))
    yield* migrate(url, before)
    const rows = yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const p = newId("p")
      yield* sql`INSERT INTO accounts (id, kind, handle, display_name, avatar_color) VALUES (${p}, 'person', 'abc', 'A', '#fff')`
      yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES (${p}, 'a@a.a', 'x', 1)`
      for (const h of ["h1", "h2", "h3"])
        yield* sql`INSERT INTO sessions (token_hash, person_id, created_at, expires_at) VALUES (${h}, ${p}, 1, 9e15)`
      yield* migrate(url, migrations)
      return yield* sql<{
        tokenHash: string
        id: string | null
        device: string | null
      }>`SELECT token_hash AS "tokenHash", id, device FROM sessions ORDER BY token_hash`
    }).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })))
    expect(rows.map((r) => r.tokenHash)).toEqual(["h1", "h2", "h3"])
    expect(rows.every((r) => typeof r.id === "string" && r.id.length > 0 && r.device === null)).toBe(true)
    expect(new Set(rows.map((r) => r.id)).size).toBe(3)
  }),
)
