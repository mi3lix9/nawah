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
  '0044 makes "me" only of Bots nobody else reaches, and widens nothing',
  () =>
    Effect.gen(function* () {
      const url = yield* freshDb
      yield* migrate(url, "0044")
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        // The rows this test needs, without the tables behind their foreign keys.
        yield* sql`SET session_replication_role = replica`
        const bot = (id: string, chatAccess = "owner", guestAccess = "off") =>
          sql`INSERT INTO bots (id, owner_id, connector_id, t3_project_id, t3_project_name, reply_in, runtime_mode,
                                use_access, chat_access, guest_access, notes, created_at)
              VALUES (${id}, 'p_1', 'k_1', 'proj', 'Proj', 'mention', 'full-access', 'members', ${chatAccess},
                      ${guestAccess}, 'mine', 1)`
        const chat = (id: string, kind: string, ...members: ReadonlyArray<string>) =>
          Effect.gen(function* () {
            yield* sql`INSERT INTO conversations (id, kind, created_at) VALUES (${id}, ${kind}, 1)`
            for (const m of members)
              yield* sql`INSERT INTO participants (conversation_id, member_id) VALUES (${id}, ${m})`
          })
        yield* bot("b_new")
        yield* bot("b_mine")
        yield* chat("c_mine", "bot-chat", "p_1", "b_mine")
        yield* bot("b_theirs")
        yield* chat("c_theirs", "bot-chat", "p_2", "b_theirs")
        yield* bot("b_group")
        yield* sql`INSERT INTO group_members (group_id, member_id, role, joined_at) VALUES ('g_1', 'b_group', 'member', 1)`
        yield* bot("b_channel")
        yield* chat("c_channel", "channel", "b_channel")
        yield* bot("b_open", "granted")
        yield* bot("b_guest", "owner", "contacts")
        yield* bot("b_called")
        yield* sql`INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, guest, state, started_at, connector_id)
                   VALUES ('t_1', 'b_called', 'c_x', 'm_1', true, 'completed', 1, 'k_1')`
        yield* sql`INSERT INTO bot_places (bot_id, group_id, limit_mode) VALUES ('b_group', 'g_1', 'auto')`

        for (const [id, level, run] of [
          ["t_7", "owner", null],
          ["t_8", "user", null],
          ["t_9", "user", "ar_gone"],
        ] as const)
          yield* sql`INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, state, level, automation_run_id,
                                            connector_id, started_at)
                     VALUES (${id}, 'b_mine', 'c_mine', 'm_1', 'completed', ${level}, ${run}, 'k_1', 1)`

        yield* migrate(url)

        const bots = yield* sql<{ b: string }>`
          SELECT concat_ws(' ', id, kind, home_group_id, use_access, chat_access, guest_access, notes) AS b FROM bots ORDER BY id`
        expect(bots.map((r) => r.b)).toEqual([
          "b_called everywhere members owner off mine",
          "b_channel everywhere members owner off mine",
          "b_group everywhere members owner off mine",
          "b_guest everywhere members owner contacts mine",
          "b_mine me members owner off mine",
          "b_new me members owner off mine",
          "b_open everywhere members granted off mine",
          "b_theirs everywhere members owner off mine",
        ])
        expect(yield* sql`SELECT limit_mode, mode, reply_in, use_access, instructions, notes FROM bot_places`).toEqual([
          { limitMode: "auto", mode: null, replyIn: null, useAccess: null, instructions: "", notes: "" },
        ])

        // Who may go on in an old T3 thread: closed where it isn't known what the thread holds.
        const turns = yield* sql<{ t: string }>`
          SELECT concat_ws(' ', id, saw_notes, third_party) AS t FROM bot_turns WHERE id > 't_6' ORDER BY id`
        expect(turns.map((r) => r.t)).toEqual(["t_7 t", "t_8 f", "t_9 t webhook"])

        // The database itself refuses what a kind has no room for.
        for (const bad of [
          sql`UPDATE bots SET guest_access = 'everyone' WHERE id = 'b_mine'`,
          sql`UPDATE bots SET chat_access = 'granted' WHERE id = 'b_mine'`,
          sql`UPDATE bots SET kind = 'group' WHERE id = 'b_mine'`,
          sql`UPDATE bots SET home_group_id = 'g_1' WHERE id = 'b_mine'`,
        ])
          expect((yield* Effect.flip(bad))._tag).toBe("SqlError")
      }).pipe(
        Effect.provide(
          PgClient.layer({
            url: Redacted.make(url),
            maxConnections: 1,
            transformResultNames: (s) => s.replace(/_(\w)/g, (_, c: string) => c.toUpperCase()),
          }),
        ),
      )
    }),
  120_000,
)
