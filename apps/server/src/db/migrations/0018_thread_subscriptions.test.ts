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

it.effect(
  "0018 backfills followers: the root's author, repliers and people @mentioned in replies, if still members",
  () =>
    Effect.gen(function* () {
      const url = yield* freshDb
      yield* migrate(url, "0018")
      const rows = yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        for (const [id, handle] of [
          ["p_ann", "ann"],
          ["p_ben", "ben"],
          ["p_cy", "cyrus"],
          ["p_dee", "deedee"],
          ["p_gone", "gone"],
        ] as const) {
          yield* sql`INSERT INTO accounts (id, kind, handle, display_name) VALUES (${id}, 'person', ${handle}, ${handle})`
          yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES (${id}, ${id + "@a.a"}, 'x', 1)`
        }
        yield* sql`INSERT INTO conversations (id, kind, last_seq, last_main_seq, created_at) VALUES ('c_1', 'chat', 4, 2, 1)`
        // m_1 (ann) is a thread: ben replies mentioning cy, gone replies (gone left). m_2 has no replies.
        yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, body, mentions, reply_count, last_reply_at, created_at)
                 VALUES ('m_1', 'c_1', 1, 'p_ann', 'root', '[]', 2, 4, 1),
                        ('m_2', 'c_1', 2, 'p_dee', 'no thread', '[]', 0, NULL, 2)`
        yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, body, mentions, thread_root_id, created_at)
                 VALUES ('m_3', 'c_1', 3, 'p_ben', 'hi @cyrus', '[{"memberId":"p_cy","start":3,"end":9}]', 'm_1', 3),
                        ('m_4', 'c_1', 4, 'p_gone', 'bye', '[]', 'm_1', 4)`
        yield* sql`INSERT INTO participants (conversation_id, member_id, last_read_seq, last_mention_seq) VALUES
        ('c_1', 'p_ann', 0, 0), ('c_1', 'p_ben', 0, 0), ('c_1', 'p_cy', 0, 0), ('c_1', 'p_dee', 0, 0)`
        yield* migrate(url, "0019")
        return yield* sql<{ root_id: string; member_id: string; conversation_id: string }>`
        SELECT root_id, member_id, conversation_id FROM thread_subscriptions ORDER BY root_id, member_id`
      }).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })))
      expect(rows).toEqual([
        { root_id: "m_1", member_id: "p_ann", conversation_id: "c_1" },
        { root_id: "m_1", member_id: "p_ben", conversation_id: "c_1" },
        { root_id: "m_1", member_id: "p_cy", conversation_id: "c_1" },
      ])
    }),
)
