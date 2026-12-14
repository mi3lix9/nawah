import { BunServices } from "@effect/platform-bun"
import { PgClient, PgMigrator } from "@effect/sql-pg"
import { it } from "@effect/vitest"
import { Effect, Redacted } from "effect"
import { Migrator, SqlClient } from "effect/sql"
import { expect, inject } from "vitest"
import { newId } from "../../util.ts"
import { migrations } from "./index.ts"

const ROOM_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/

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

it.effect("0004 gives rooms that already share a name distinct, valid names", () =>
  Effect.gen(function* () {
    const url = yield* freshDb
    yield* migrate(url, { "0001_init": migrations["0001_init"] })
    const rows = yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const p = newId("p")
      const g = newId("g")
      yield* sql`INSERT INTO people (id, handle, display_name, avatar_color, email, password_hash, created_at) VALUES (${p}, 'abc', 'A', '#fff', 'a@a.a', 'x', 1)`
      yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES (${g}, 'G', ${p}, 1)`
      for (const [i, name] of ["dup", "dup", "dup", "dup-2"].entries()) {
        const r = newId("r")
        const c = newId("c")
        yield* sql`INSERT INTO conversations (id, kind, room_id, group_id, created_at) VALUES (${c}, 'room', ${r}, ${g}, 1)`
        yield* sql`INSERT INTO rooms (id, group_id, conversation_id, name, position) VALUES (${r}, ${g}, ${c}, ${name}, ${i})`
      }
      yield* migrate(url, migrations)
      return yield* sql<{ name: string }>`SELECT name FROM rooms ORDER BY position`
    }).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })))
    const names = rows.map((r) => r.name)
    expect(new Set(names).size).toBe(4)
    expect(names.every((n) => ROOM_NAME.test(n))).toBe(true)
    expect(names[0]).toBe("dup")
  }),
)
