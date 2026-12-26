import { BunServices } from "@effect/platform-bun"
import { PgClient, PgMigrator } from "@effect/sql-pg"
import { it } from "@effect/vitest"
import { Effect, Redacted } from "effect"
import { Migrator, SqlClient } from "effect/sql"
import { expect, inject } from "vitest"
import { migrations } from "./index.ts"

const db = (url: string) => PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })

const migrate = (url: string, before?: string) =>
  PgMigrator.run({
    loader: Migrator.fromRecord(
      Object.fromEntries(Object.entries(migrations).filter(([k]) => before === undefined || k < before)) as never,
    ),
  }).pipe(Effect.provide(BunServices.layer), Effect.provide(db(url)))

it.effect(
  "0056 and 0057 on a server in use: no Group is deleted, no link is stopped, and leaving still forgets a member's choices",
  () =>
    Effect.gen(function* () {
      const name = `m_${Math.random().toString(36).slice(2, 10)}`
      yield* Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) => sql.unsafe(`CREATE DATABASE ${name}`)).pipe(
        Effect.provide(db(inject("pgUri"))),
      )
      const uri = new URL(inject("pgUri"))
      uri.pathname = `/${name}`
      const url = uri.toString()
      yield* migrate(url, "0056")
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* sql`INSERT INTO accounts (id, kind, handle, display_name) VALUES ('p_1', 'person', 'ann', 'Ann')`
        yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES ('p_1', 'a@test.dev', 'x', 1)`
        yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES ('g_1', 'Team', 'p_1', 1)`
        yield* sql`INSERT INTO group_members (group_id, member_id, role, joined_at) VALUES ('g_1', 'p_1', 'owner', 1)`
        yield* sql`INSERT INTO summary_choices (person_id, group_id) VALUES ('p_1', 'g_1')`
        yield* sql`INSERT INTO invites (code, group_id, created_by, expires_at) VALUES ('abc', 'g_1', 'p_1', 9)`

        yield* migrate(url)

        expect(yield* sql`SELECT code FROM invites WHERE stopped_at IS NULL`).toHaveLength(1)
        expect(yield* sql`SELECT 1 FROM deleted_groups`).toHaveLength(0)
        // Nobody knows any more who added them: that reads as nobody.
        expect(yield* sql`SELECT added_by FROM group_members`).toEqual([{ added_by: null }])
        yield* sql`DELETE FROM group_members WHERE member_id = 'p_1'`
        expect(yield* sql`SELECT 1 FROM summary_choices`).toHaveLength(0)
      }).pipe(Effect.provide(db(url)))
    }),
  60_000,
)
