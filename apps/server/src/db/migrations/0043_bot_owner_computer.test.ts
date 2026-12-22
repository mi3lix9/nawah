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
  "0043 closes Bots that ran only on the asker's computer, and starts nobody's request on the owner's",
  () =>
    Effect.gen(function* () {
      const url = yield* freshDb
      yield* migrate(url, "0043")
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        // The rows this test needs, without the tables behind their foreign keys.
        yield* sql`SET session_replication_role = replica`
        const followed = { promise: "always", spend: "always" }
        for (const [id, runsOn, gates] of [
          ["b_owner", "owner", followed],
          ["b_either", "user-then-owner", { ...followed, spend: "never" }],
          ["b_user", "user", followed],
        ] as const) {
          yield* sql`INSERT INTO bots (id, owner_id, connector_id, t3_project_id, t3_project_name, reply_in, runs_on, runtime_mode,
                                       use_access, chat_access, guest_access, gates, created_at)
                     VALUES (${id}, 'p_1', 'k_1', 'proj', 'Proj', 'mention', ${runsOn}, 'full-access', 'members', 'everyone',
                             'everyone', ${JSON.stringify(gates)}::jsonb, 1)`
          for (const [who, level] of [
            ["p_2", "trusted"],
            ["p_3", "blocked"],
          ])
            yield* sql`INSERT INTO bot_grants (bot_id, subject_kind, subject_id, level, "by", created_at)
                       VALUES (${id}, 'person', ${who}, ${level}, 'p_1', 1)`
        }
        for (const [id, state, runner] of [
          ["t_owner", "queued", null],
          ["t_queued", "queued", "p_2"],
          ["t_waiting", "awaiting-approval", "p_2"],
          ["t_done", "completed", "p_2"],
        ] as const) {
          yield* sql`INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, reply_message_id, state, started_at,
                                            connector_id, runner_person_id)
                     VALUES (${id}, 'b_either', 'c_1', 'm_x', ${`m_${id}`}, ${state}, 1, 'k_2', ${runner})`
          yield* sql`INSERT INTO approvals (id, bot_id, turn_id, conversation_id, t3_request_id, tool, summary, state, created_at)
                     VALUES (${`a_${id}`}, 'b_either', ${id}, 'c_1', 'r', 'command', 'ls', 'pending', 1)`
        }
        yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, body, streaming, created_at)
                   VALUES ('m_t_waiting', 'c_1', 1, 'b_either', 'half', true, 1)`
        for (const [id, who] of [
          ["x_1", null],
          ["x_2", "p_2"],
        ])
          yield* sql`INSERT INTO approval_rules (id, bot_id, tool, pattern, created_by, created_at, person_id)
                     VALUES (${id}, 'b_either', 'command', 'ls', 'p_1', 1, ${who})`

        yield* migrate(url, "0044")

        const bots = yield* sql<{ b: string }>`
          SELECT concat_ws(' ', id, use_access, chat_access, guest_access, runtime_mode, gates_follow_mode) AS b FROM bots ORDER BY id`
        expect(bots.map((r) => r.b)).toEqual([
          "b_either members everyone everyone full-access f",
          "b_owner members everyone everyone full-access t",
          "b_user owner owner off full-access t",
        ])
        const grants = yield* sql<{ g: string }>`SELECT bot_id || ' ' || level AS g FROM bot_grants ORDER BY 1`
        expect(grants.map((r) => r.g)).toEqual([
          "b_either blocked",
          "b_either trusted",
          "b_owner blocked",
          "b_owner trusted",
          "b_user blocked",
        ])
        const turns = yield* sql<{ t: string }>`SELECT id || ' ' || state AS t FROM bot_turns ORDER BY 1`
        expect(turns.map((r) => r.t)).toEqual([
          "t_done completed",
          "t_owner queued",
          "t_queued stopped",
          "t_waiting stopped",
        ])
        const asks = yield* sql<{ a: string }>`SELECT id || ' ' || state AS a FROM approvals ORDER BY 1`
        expect(asks.map((r) => r.a)).toEqual([
          "a_t_done expired",
          "a_t_owner pending",
          "a_t_queued expired",
          "a_t_waiting expired",
        ])
        expect(yield* sql`SELECT body, streaming FROM messages`).toEqual([
          { body: "half\n\nStopped.", streaming: false },
        ])
        expect(yield* sql`SELECT id, match FROM approval_rules`).toEqual([{ id: "x_1", match: "exact" }])
      }).pipe(Effect.provide(db(url)))
    }),
  { timeout: 120_000 },
)
