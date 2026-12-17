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

it.effect("0015 backfills thread reads: seen threads stay read, reply authors keep theirs, the rest stays unread", () =>
  Effect.gen(function* () {
    const url = yield* freshDb
    yield* migrate(url, "0015")
    const rows = yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      for (const [id, handle] of [
        ["p_ann", "ann"],
        ["p_ben", "ben"],
        ["p_cy", "cyrus"],
        ["p_dee", "deedee"],
      ] as const) {
        yield* sql`INSERT INTO accounts (id, kind, handle, display_name) VALUES (${id}, 'person', ${handle}, ${handle})`
        yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES (${id}, ${id + "@a.a"}, 'x', 1)`
      }
      yield* sql`INSERT INTO conversations (id, kind, last_seq, last_main_seq, created_at) VALUES ('c_1', 'chat', 5, 2, 1)`
      // Root m_1 (seq 1) has replies at seq 3 (ben) and 5 (cy); last_reply_seq will be 5.
      yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, body, mentions, reply_count, last_reply_at, created_at)
                 VALUES ('m_1', 'c_1', 1, 'p_ann', 'root', '[]', 2, 5, 1),
                        ('m_2', 'c_1', 2, 'p_ann', 'no thread', '[]', 0, NULL, 2)`
      yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, body, mentions, thread_root_id, created_at)
                 VALUES ('m_3', 'c_1', 3, 'p_ben', 'r1', '[]', 'm_1', 3), ('m_5', 'c_1', 5, 'p_cy', 'r2', '[]', 'm_1', 5)`
      // ann read it all; ben read to 4 (ben's own reply counts, cy's seq 5 not seen); cy: nothing read, cy replied; dee: nothing.
      yield* sql`INSERT INTO participants (conversation_id, member_id, last_read_seq, last_mention_seq) VALUES
        ('c_1', 'p_ann', 5, 0), ('c_1', 'p_ben', 4, 0), ('c_1', 'p_cy', 0, 0), ('c_1', 'p_dee', 0, 0)`
      yield* migrate(url, "0016")
      const reads = yield* sql<{ member_id: string; read_seq: number }>`
        SELECT member_id, read_seq FROM thread_reads WHERE root_id = 'm_1' ORDER BY member_id`
      const unread = yield* sql<{ member_id: string; unread: boolean }>`
        SELECT p.member_id, r.last_reply_seq > COALESCE(tr.read_seq, 0) AS unread
        FROM messages r JOIN participants p ON p.conversation_id = r.conversation_id
        LEFT JOIN thread_reads tr ON tr.root_id = r.id AND tr.member_id = p.member_id
        WHERE r.id = 'm_1' ORDER BY p.member_id`
      const noThread = yield* sql`SELECT 1 FROM thread_reads WHERE root_id = 'm_2'`
      return { reads, unread, noThread }
    }).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })))
    expect(rows.reads).toEqual([
      { member_id: "p_ann", read_seq: 5 },
      { member_id: "p_ben", read_seq: 3 },
      { member_id: "p_cy", read_seq: 5 },
    ])
    expect(rows.unread).toEqual([
      { member_id: "p_ann", unread: false },
      { member_id: "p_ben", unread: true },
      { member_id: "p_cy", unread: false },
      { member_id: "p_dee", unread: true },
    ])
    expect(rows.noThread).toHaveLength(0)
  }),
)
