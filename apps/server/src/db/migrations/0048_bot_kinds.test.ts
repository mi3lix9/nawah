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
  '0048 makes "me" only of Bots nobody else reaches, and widens nothing',
  () =>
    Effect.gen(function* () {
      const url = yield* freshDb
      yield* migrate(url, "0048")
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        // The rows this test needs, without the tables behind their foreign keys.
        yield* sql`SET session_replication_role = replica`
        // The owner's account is there: a later migration makes the foreign key to it anew.
        yield* sql`INSERT INTO accounts (id, kind, handle, display_name) VALUES ('p_1', 'person', 'ann', 'Ann')`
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

        yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, kind, body, ref, created_at)
                   VALUES ('m_after', 'c_mine', 1, 'b_mine', 'system', 'Approval', 'automation-run', 1)`
        yield* sql`INSERT INTO automations (id, bot_id, name, enabled, when_json, prompt, target_json, time_zone, thread,
                                            skip_if_nothing_new, created_by, scratch, created_at)
                   VALUES ('au_1', 'b_mine', 'Hook', true, '{"_tag":"webhook"}', 'x', '{"_tag":"quiet"}', 'UTC', 'continue',
                           false, 'owner', 'theirs', 1),
                          ('au_2', 'b_mine', 'Daily', true, '{"_tag":"interval","minutes":60}', 'x', '{"_tag":"quiet"}', 'UTC',
                           'continue', false, 'owner', 'mine', 1),
                          ('au_3', 'b_mine', 'Desk', true, '{"_tag":"connection","connectionId":"cn_1"}', 'x', '{"_tag":"in-place"}',
                           'UTC', 'continue', false, 'owner', 'a visitor''s', 1)`
        for (const id of ["tr_hook", "tr_person"])
          yield* sql`INSERT INTO team_runs (id, conversation_id, root_message_id, starter_id, starter_level, first_bot_id, state,
                                            limits, max_steps, started_at)
                     VALUES (${id}, 'c_mine', 'm_1', 'p_1', 'user', 'b_mine', 'limit', '{}', 12, 1)`
        for (const [id, level, over] of [
          ["t_a", "owner", {}],
          ["t_b", "user", { asker_id: "p_2" }],
          ["t_b2", "user", {}],
          ["t_c", "user", { automation_run_id: "ar_gone", team_run_id: "tr_hook" }],
          ["t_d", "owner", { automation_run_id: "ar_gone" }],
          ["t_e", "user", { asker_id: "x_1" }],
          ["t_f", "owner", { trigger_message_id: "m_after" }],
          ["t_g", "user", { team_run_id: "tr_hook" }],
          ["t_h", "user", { asker_id: "p_2", team_run_id: "tr_person" }],
        ] as const)
          yield* sql`INSERT INTO bot_turns ${sql.insert({
            id,
            bot_id: "b_mine",
            conversation_id: "c_mine",
            trigger_message_id: "m_1",
            state: "completed",
            level,
            asker_id: "p_1",
            connector_id: "k_1",
            started_at: 1,
            ...over,
          })}`

        // Not 0073 on: it writes to every Bot, and Postgres then asks for the owners that aren't here.
        yield* migrate(url, "0073")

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
          SELECT concat_ws(' ', id, origin, saw_private, contact_id) AS t FROM bot_turns WHERE id >= 't_a' ORDER BY id`
        expect(turns.map((r) => r.t)).toEqual([
          "t_a person t",
          "t_b person f",
          "t_b2 unknown f x_unknown",
          "t_c unknown t x_unknown",
          "t_d automation t",
          "t_e outside f x_1",
          "t_f unknown t x_unknown",
          "t_g unknown f x_unknown",
          "t_h person f",
        ])
        expect(yield* sql`SELECT id, origin FROM team_runs ORDER BY id`).toEqual([
          { id: "tr_hook", origin: "unknown" },
          { id: "tr_person", origin: "person" },
        ])
        expect(yield* sql`SELECT scratch, third_party_scratch FROM automations ORDER BY id`).toEqual([
          { scratch: "", thirdPartyScratch: "theirs" },
          { scratch: "mine", thirdPartyScratch: "" },
          { scratch: "", thirdPartyScratch: "" },
        ])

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
