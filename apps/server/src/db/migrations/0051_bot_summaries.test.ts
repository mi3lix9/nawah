import { BunServices } from "@effect/platform-bun"
import { PgClient, PgMigrator } from "@effect/sql-pg"
import { it } from "@effect/vitest"
import { Effect, Redacted } from "effect"
import { Migrator, SqlClient } from "effect/sql"
import { expect, inject } from "vitest"
import { migrations } from "./index.ts"

const db = (url: string) => PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })

const freshDb = Effect.gen(function* () {
  const name = `m_${Math.random().toString(36).slice(2, 10)}`
  yield* (yield* SqlClient.SqlClient).unsafe(`CREATE DATABASE ${name}`)
  const uri = new URL(inject("pgUri"))
  uri.pathname = `/${name}`
  return uri.toString()
}).pipe(Effect.provide(db(inject("pgUri"))))

const migrate = (url: string, before?: string) =>
  PgMigrator.run({
    loader: Migrator.fromRecord(
      Object.fromEntries(Object.entries(migrations).filter(([k]) => before === undefined || k < before)) as never,
    ),
  }).pipe(Effect.provide(BunServices.layer), Effect.provide(db(url)))

it.effect(
  "0051 leaves every place with summaries off, allows one reader per Group, and takes away what lost its source",
  () =>
    Effect.gen(function* () {
      const url = yield* freshDb
      yield* migrate(url, "0051")
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* sql`INSERT INTO accounts (id, kind, handle, display_name) VALUES
          ('p_1', 'person', 'ann', 'Ann'), ('b_1', 'bot', 'one', 'One'), ('b_2', 'bot', 'two', 'Two')`
        // The rows this test needs, without the tables behind their foreign keys.
        yield* sql`SET session_replication_role = replica`
        yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES ('p_1', 'a@test.dev', 'x', 1)`
        for (const id of ["b_1", "b_2"])
          yield* sql`INSERT INTO bots (id, owner_id, connector_id, t3_project_id, t3_project_name, reply_in, runtime_mode, created_at)
                     VALUES (${id}, 'p_1', 'k_1', 'proj', 'Proj', 'mention', 'auto', 1)`
        yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES ('g_1', 'Team', 'p_1', 1)`
        yield* sql`INSERT INTO conversations (id, kind, group_id, created_at) VALUES ('c_1', 'room', 'g_1', 1)`
        yield* sql`INSERT INTO bot_places (bot_id, group_id) VALUES ('b_1', 'g_1'), ('b_2', 'g_1')`
        yield* sql`INSERT INTO participants (conversation_id, member_id) VALUES ('c_1', 'p_1'), ('c_1', 'b_1')`
        for (const n of [1, 2, 3])
          yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, body, created_at)
                     VALUES (${`m_${n}`}, 'c_1', ${n}, 'p_1', 'hi', 1)`
        yield* sql`SET session_replication_role = DEFAULT`

        yield* migrate(url)

        const places = yield* sql<{ p: string }>`
          SELECT concat_ws(' ', bot_id, summaries, summaries_min, summaries_per_day, summaries_follow_ups) AS p
          FROM bot_places ORDER BY bot_id`
        expect(places.map((r) => r.p)).toEqual(["b_1 f 30 10 t", "b_2 f 30 10 t"])
        yield* sql`UPDATE bot_places SET summaries = true WHERE bot_id = 'b_1'`
        expect((yield* Effect.exit(sql`UPDATE bot_places SET summaries = true WHERE bot_id = 'b_2'`))._tag).toBe(
          "Failure",
        )

        yield* sql`INSERT INTO readings (id, conversation_id, group_id, bot_id, state, first_seq, through_seq, now_line, created_at)
                   VALUES ('rd_1', 'c_1', 'g_1', 'b_1', 'published', 1, 2, 'Line', 1)`
        for (const n of [1, 2]) {
          yield* sql`INSERT INTO reading_items (id, reading_id, conversation_id, position, kind, title, text, created_at)
                     VALUES (${`ri_${n}`}, 'rd_1', 'c_1', ${n}, 'fyi', 'T', 'T', 1)`
          yield* sql`INSERT INTO reading_item_sources (item_id, message_id) VALUES (${`ri_${n}`}, ${`m_${n}`})`
        }
        const items = sql<{ id: string }>`SELECT id FROM reading_items ORDER BY id`.pipe(
          Effect.map((r) => r.map((x) => x.id)),
        )
        const line = sql<{ line: string | null }>`SELECT now_line AS line FROM readings`.pipe(
          Effect.map((r) => r[0]?.line),
        )
        // Outside the reading, and a change that isn't what the message says.
        yield* sql`UPDATE messages SET body = 'new' WHERE id = 'm_3'`
        yield* sql`UPDATE messages SET reply_count = 1 WHERE id = 'm_1'`
        expect([yield* items, yield* line]).toEqual([["ri_1", "ri_2"], "Line"])
        yield* sql`UPDATE messages SET body = 'new' WHERE id = 'm_1'`
        expect([yield* items, yield* line]).toEqual([["ri_2"], null])
        yield* sql`DELETE FROM messages WHERE id = 'm_2'`
        expect(yield* items).toEqual([])

        yield* sql`INSERT INTO private_messages (id, conversation_id, bot_id, person_id, kind, content, after_seq, created_at)
                   VALUES ('pm_1', 'c_1', 'b_1', 'p_1', 'answer', '{"question":"?","answer":null,"failed":false}', 0, 1)`
        yield* sql`DELETE FROM summary_changes`
        yield* sql`DELETE FROM participants WHERE member_id = 'p_1'`
        expect(yield* sql`SELECT 1 FROM private_messages`).toEqual([])
        expect(
          yield* sql`SELECT person_id, private_message_id FROM summary_changes WHERE private_message_id IS NOT NULL`,
        ).toEqual([{ person_id: "p_1", private_message_id: "pm_1" }])
        yield* sql`UPDATE bot_places SET summaries = false WHERE bot_id = 'b_1'`
        expect(yield* sql`SELECT 1 FROM readings`).toEqual([])
      }).pipe(Effect.provide(db(url)))
    }),
  { timeout: 60_000 },
)
