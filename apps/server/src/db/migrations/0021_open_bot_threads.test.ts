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

const migrate = (url: string, upTo: string) =>
  PgMigrator.run({
    loader: Migrator.fromRecord(Object.fromEntries(Object.entries(migrations).filter(([k]) => k < upTo)) as never),
  }).pipe(
    Effect.provide(BunServices.layer),
    Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })),
  )

it.effect("0021 reopens closed threads in Bot chats only", () =>
  Effect.gen(function* () {
    const url = yield* freshDb
    yield* migrate(url, "0021")
    const rows = yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO accounts (id, kind, handle, display_name) VALUES ('p_ann', 'person', 'ann', 'ann')`
      yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES ('p_ann', 'p_ann@a.a', 'x', 1)`
      yield* sql`INSERT INTO conversations (id, kind, created_at) VALUES ('c_bot', 'bot-chat', 1), ('c_dm', 'chat', 1)`
      yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, body, mentions, reply_count, last_reply_at, thread_closed_at, thread_closed_by, created_at)
                 VALUES ('m_bot', 'c_bot', 1, 'p_ann', 'root', '[]', 1, 2, 3, 'p_ann', 1),
                        ('m_dm', 'c_dm', 1, 'p_ann', 'root', '[]', 1, 2, 3, 'p_ann', 1)`
      yield* migrate(url, "0022")
      return yield* sql<{ id: string; closed_at: number | null; closed_by: string | null }>`
        SELECT id, thread_closed_at AS closed_at, thread_closed_by AS closed_by FROM messages ORDER BY id`
    }).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })))
    expect(rows).toEqual([
      { id: "m_bot", closed_at: null, closed_by: null },
      { id: "m_dm", closed_at: 3, closed_by: "p_ann" },
    ])
  }),
)
