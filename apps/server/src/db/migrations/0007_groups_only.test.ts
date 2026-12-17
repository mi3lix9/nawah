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

const migrate = (url: string, record: Record<string, unknown>) =>
  PgMigrator.run({ loader: Migrator.fromRecord(record as never) }).pipe(
    Effect.provide(BunServices.layer),
    Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })),
  )

const before = Object.fromEntries(Object.entries(migrations).filter(([k]) => k < "0007"))
/** Up to 0007 only, so later migrations' new columns don't show in the before/after compare. */
const through0007 = Object.fromEntries(Object.entries(migrations).filter(([k]) => k < "0008"))

it.effect("0007 turns group chats into one-room Groups that keep their conversation, messages and read state", () =>
  Effect.gen(function* () {
    const url = yield* freshDb
    yield* migrate(url, before)
    const result = yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      for (const [id, kind, handle, name] of [
        ["p_1", "person", "ann", "Ann"],
        ["p_2", "person", "ben", "Ben"],
        ["p_3", "person", "cyrus", "Cy"],
        ["b_1", "bot", "helper", "Helper"],
      ] as const)
        yield* sql`INSERT INTO accounts (id, kind, handle, display_name) VALUES (${id}, ${kind}, ${handle}, ${name})`
      for (const id of ["p_1", "p_2", "p_3"])
        yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES (${id}, ${id + "@a.a"}, 'x', 1)`
      yield* sql`INSERT INTO connectors (id, owner_id, name, token_hash, created_at) VALUES ('k_1', 'p_1', 'laptop', 'h', 1)`
      yield* sql`INSERT INTO bots (id, owner_id, connector_id, t3_project_id, t3_project_name, reply_in, created_at)
                 VALUES ('b_1', 'p_1', 'k_1', 'p', 'proj', 'mention', 1)`
      // c_titled: titled, with a Bot. c_plain: no title. c_chat: a plain chat that must stay as it is.
      yield* sql`INSERT INTO conversations (id, kind, title, last_seq, last_main_seq, created_at)
                 VALUES ('c_titled', 'group-chat', 'Trio', 2, 2, 10), ('c_plain', 'group-chat', NULL, 1, 1, 20)`
      yield* sql`INSERT INTO conversations (id, kind, pair_key, created_at) VALUES ('c_chat', 'chat', 'p_1:p_2', 30)`
      yield* sql`INSERT INTO participants (conversation_id, member_id, last_read_seq, last_mention_seq) VALUES
        ('c_titled', 'p_2', 1, 2), ('c_titled', 'p_1', 2, 0), ('c_titled', 'p_3', 0, 0), ('c_titled', 'b_1', 0, 0),
        ('c_plain', 'p_3', 1, 0), ('c_plain', 'p_2', 0, 0), ('c_plain', 'p_1', 0, 0),
        ('c_chat', 'p_1', 0, 0), ('c_chat', 'p_2', 0, 0)`
      yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, body, mentions, reply_count, created_at) VALUES
        ('m_1', 'c_titled', 1, 'p_1', 'hello', '[]', 1, 11),
        ('m_2', 'c_titled', 2, 'p_1', 'hi @ben', '["p_2"]', 0, 12),
        ('m_3', 'c_plain', 1, 'p_2', 'yo', '[]', 0, 21)`
      yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, body, thread_root_id, created_at)
                 VALUES ('m_4', 'c_titled', 3, 'b_1', 'in thread', 'm_1', 13)`
      const snapshot = () =>
        sql<{ t: string; j: string }>`
          SELECT * FROM (
            SELECT 'messages' AS t, to_jsonb(m)::text AS j FROM messages m
            UNION ALL SELECT 'participants', to_jsonb(p)::text FROM participants p) x ORDER BY t, j`
      const old = yield* snapshot()

      yield* migrate(url, through0007)

      const convs = yield* sql<{ id: string; kind: string; room_id: string | null; group_id: string | null }>`
        SELECT id, kind, room_id, group_id FROM conversations ORDER BY id`
      const groups = yield* sql<{
        name: string
        owner_id: string
        created_at: number
        photo_updated_at: number | null
      }>`
        SELECT g.name, g.owner_id, g.created_at, g.photo_updated_at
        FROM groups g JOIN conversations c ON c.group_id = g.id ORDER BY c.id`
      const rooms = yield* sql<{ conversation_id: string; name: string; position: number; section_id: string | null }>`
        SELECT conversation_id, name, position, section_id FROM rooms ORDER BY conversation_id`
      const members = yield* sql<{ conversation_id: string; member_id: string; role: string; joined_at: number }>`
        SELECT c.id AS conversation_id, gm.member_id, gm.role, gm.joined_at
        FROM group_members gm JOIN conversations c ON c.group_id = gm.group_id ORDER BY c.id, gm.member_id`
      const now = yield* snapshot()
      return { convs, groups, rooms, members, old, now }
    }).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })))

    expect(result.convs.map((c) => [c.id, c.kind, c.room_id !== null, c.group_id !== null])).toEqual([
      ["c_chat", "chat", false, false],
      ["c_plain", "room", true, true],
      ["c_titled", "room", true, true],
    ])
    // The title names the Group; without one, the people's names do (never the Bot's).
    expect(result.groups).toEqual([
      { name: "Ann, Ben, Cy", owner_id: "p_1", created_at: 20, photo_updated_at: null },
      { name: "Trio", owner_id: "p_1", created_at: 10, photo_updated_at: null },
    ])
    expect(result.rooms).toEqual([
      { conversation_id: "c_plain", name: "general", position: 1, section_id: null },
      { conversation_id: "c_titled", name: "general", position: 1, section_id: null },
    ])
    // The earliest person owns it, the other people are admins, the Bot is a member.
    expect(result.members.filter((m) => m.conversation_id === "c_titled").map((m) => [m.member_id, m.role])).toEqual([
      ["b_1", "member"],
      ["p_1", "owner"],
      ["p_2", "admin"],
      ["p_3", "admin"],
    ])
    expect(result.members.filter((m) => m.conversation_id === "c_plain").map((m) => m.role)).toEqual([
      "owner",
      "admin",
      "admin",
    ])
    // Rows only in old: none. Rows only in new: none. Messages (threads, mentions) and read markers are the same.
    expect(result.now).toEqual(result.old)
  }),
)

it.effect("0007 drops a group chat nobody is left in", () =>
  Effect.gen(function* () {
    const url = yield* freshDb
    yield* migrate(url, before)
    const left = yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO conversations (id, kind, title, created_at) VALUES ('c_empty', 'group-chat', 'Gone', 1)`
      yield* migrate(url, through0007)
      return yield* sql`SELECT id FROM conversations`
    }).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })))
    expect(left).toEqual([])
  }),
)
