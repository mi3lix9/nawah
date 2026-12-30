import { BunServices } from "@effect/platform-bun"
import { PgClient, PgMigrator } from "@effect/sql-pg"
import { it } from "@effect/vitest"
import { Effect, Redacted } from "effect"
import { Migrator, SqlClient } from "effect/sql"
import { expect, inject } from "vitest"
import { eventually, TestApp } from "../../test/support.ts"
import { migrations } from "../db/migrations/index.ts"
import { bodyMatches } from "./bodyMatches.ts"
import { buildSearchIndexes, SEARCH_INDEX_LOCK } from "./searchIndexes.ts"

const db = (url: string, maxConnections = 3) => PgClient.layer({ url: Redacted.make(url), maxConnections })
const random = () => Math.random().toString(36).slice(2, 10)

/** A migrated database, `role` its tables' owner when given (it doesn't own the database). */
const migrated = (role?: string) =>
  Effect.gen(function* () {
    const name = `s_${random()}`
    const uri = new URL(inject("pgUri"))
    uri.pathname = `/${name}`
    const admin = uri.toString()
    yield* Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) => sql.unsafe(`CREATE DATABASE ${name}`)).pipe(
      Effect.provide(db(inject("pgUri"))),
    )
    if (role !== undefined) {
      yield* Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
        Effect.andThen(
          sql.unsafe(`CREATE ROLE ${role} LOGIN PASSWORD 'x'`),
          sql.unsafe(`GRANT ALL ON SCHEMA public TO ${role}`),
        ),
      ).pipe(Effect.provide(db(admin)))
      uri.username = role
      uri.password = "x"
    }
    const url = uri.toString()
    yield* PgMigrator.run({ loader: Migrator.fromRecord(migrations) }).pipe(
      Effect.provide(BunServices.layer),
      Effect.provide(db(url)),
    )
    return { url, admin }
  })

const indexes = Effect.flatMap(
  Effect.service(SqlClient.SqlClient),
  (sql) => sql<{ name: string; valid: boolean; oid: number }>`
    SELECT c.relname AS name, i.indisvalid AS valid, c.oid::int AS oid
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
    WHERE c.relname IN ('messages_newest', 'messages_search_trgm', 'messages_media_kind', 'messages_links') ORDER BY 1`,
)
const all = [
  { name: "messages_links", valid: true },
  { name: "messages_media_kind", valid: true },
  { name: "messages_newest", valid: true },
  { name: "messages_search_trgm", valid: true },
]

it.effect("no migration builds them; the build does, once, and builds an invalid one again", () =>
  Effect.gen(function* () {
    const { url } = yield* migrated()
    yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      expect(yield* indexes).toEqual([])
      yield* buildSearchIndexes
      const first = yield* indexes
      expect(first).toMatchObject(all)
      yield* buildSearchIndexes
      expect(yield* indexes).toEqual(first)
      // What a build that was cut off leaves.
      yield* sql`UPDATE pg_index SET indisvalid = false WHERE indexrelid = 'messages_newest'::regclass`
      yield* buildSearchIndexes
      const again = yield* indexes
      expect(again).toMatchObject(all)
      expect(again[2]!.oid).not.toBe(first[2]!.oid)
      expect(again.toSpliced(2, 1)).toEqual(first.toSpliced(2, 1))
      // The lock is free again.
      expect(
        yield* sql`SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
      ).toEqual([])
    }).pipe(Effect.provide(db(url)))
  }),
)

it.effect("while one server builds, another leaves it alone; two at once build each index once", () =>
  Effect.gen(function* () {
    const { url } = yield* migrated()
    yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* sql.withTransaction(
        Effect.gen(function* () {
          yield* sql`SELECT pg_advisory_xact_lock(${SEARCH_INDEX_LOCK}::bigint)`
          yield* buildSearchIndexes.pipe(Effect.provide(db(url)))
        }),
      )
      expect(yield* indexes).toEqual([])
      const build = buildSearchIndexes.pipe(Effect.provide(db(url)))
      yield* Effect.all([build, build], { concurrency: 2 })
      expect(yield* indexes).toMatchObject(all)
    }).pipe(Effect.provide(db(url)))
  }),
)

it.effect("without the right to add pg_trgm the others are built, and at a start after someone added it, all", () =>
  Effect.gen(function* () {
    const { url, admin } = yield* migrated(`r_${random()}`)
    yield* buildSearchIndexes.pipe(Effect.provide(db(url)))
    expect(yield* indexes.pipe(Effect.provide(db(url)))).toMatchObject(all.slice(0, 3))
    yield* Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) => sql`CREATE EXTENSION pg_trgm`).pipe(
      Effect.provide(db(admin)),
    )
    yield* buildSearchIndexes.pipe(Effect.provide(db(url)))
    expect(yield* indexes.pipe(Effect.provide(db(url)))).toMatchObject(all)
  }),
)

it.layer(TestApp, { timeout: 120_000 })("the app", (it) => {
  it.effect("builds them in the background, and the planner takes them for what search writes", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      expect(yield* eventually(indexes, (r) => r.length === 4 && r.every((i) => i.valid))).toMatchObject(all)
      // Enough messages for an index to be worth it; one word is in all of them, another in one.
      yield* sql`INSERT INTO conversations (id, kind, pair_key, created_at) VALUES ('c_plan', 'chat', 'plan', 1)`
      yield* sql`
        INSERT INTO messages (id, conversation_id, seq, author_id, body, created_at)
        SELECT 'm_plan' || n, 'c_plan', n, 'x_plan',
               'everywhere ' || md5(n::text) || CASE WHEN n = 77 THEN ' أحمد' ELSE '' END, n
        FROM generate_series(1, 20000) n`
      yield* sql`VACUUM ANALYZE messages`
      const plan = (word: string) =>
        sql<{ "QUERY PLAN": string }>`
          EXPLAIN SELECT m.id FROM messages m
          WHERE m.deleted_at IS NULL AND m.kind IN ('text', 'bot-reply') AND ${bodyMatches(sql, word)}
          ORDER BY m.created_at DESC, m.id DESC LIMIT 51`.pipe(Effect.map((rows) => JSON.stringify(rows)))
      expect(yield* plan("احمد")).toContain("messages_search_trgm")
      expect(yield* plan("everywhere")).toContain("messages_newest")
    }),
  )
})
