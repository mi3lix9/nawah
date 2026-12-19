import { BunServices } from "@effect/platform-bun"
import { PgClient, PgMigrator } from "@effect/sql-pg"
import { it } from "@effect/vitest"
import { bitOf, PERMISSIONS } from "@nawah/contracts"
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

const before = Object.fromEntries(Object.entries(migrations).filter(([k]) => k < "0033"))

it("the bits the migration writes are the contract's", () => {
  expect(bitOf("ManageMessages")).toBe(1n << 12n)
  expect(bitOf("PinMessages")).toBe(1n << 20n)
  expect(PERMISSIONS[12]).toBe("ManageMessages")
  expect(PERMISSIONS[20]).toBe("PinMessages")
})

it.effect(
  "0033 gives PinMessages to every role and overwrite that has ManageMessages, and only those",
  () =>
    Effect.gen(function* () {
      const url = yield* freshDb
      yield* migrate(url, before)
      const manage = 1 << 12
      const other = 1 << 3
      const result = yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* sql`INSERT INTO accounts (id, kind, handle, display_name) VALUES ('p_1', 'person', 'ann', 'ann')`
        yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES ('p_1', 'p_1@a.a', 'x', 1)`
        yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES ('g_1', 'One', 'p_1', 10)`
        yield* sql`INSERT INTO group_roles (id, group_id, name, position, permissions, created_at) VALUES
          ('ro_mods', 'g_1', 'Mods', 2, ${manage | other}, 1),
          ('ro_plain', 'g_1', 'Plain', 3, ${other}, 1)`
        yield* sql`INSERT INTO group_overwrites (group_id, scope_kind, scope_id, target_kind, target_id, allow, deny) VALUES
          ('g_1', 'room', 'r_1', 'role', 'ro_mods', ${manage}, 0),
          ('g_1', 'room', 'r_1', 'role', 'ro_plain', ${other}, ${manage}),
          ('g_1', 'room', 'r_2', 'role', 'ro_mods', 0, ${manage})`

        yield* migrate(url, migrations)

        const roles = yield* sql<{ id: string; permissions: string }>`
          SELECT id, permissions::text AS permissions FROM group_roles WHERE id LIKE 'ro\\_%' ORDER BY id`
        const overwrites = yield* sql<{ scope_id: string; target_id: string; allow: string; deny: string }>`
          SELECT scope_id, target_id, allow::text AS allow, deny::text AS deny FROM group_overwrites
          ORDER BY scope_id, target_id`
        // The new table keeps one shared pin per message and one personal pin per message and member.
        yield* sql`INSERT INTO conversations (id, kind, created_at) VALUES ('c_1', 'chat', 1)`
        yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, kind, body, created_at)
                   VALUES ('m_1', 'c_1', 1, 'p_1', 'text', 'hi', 1)`
        const pin = (member: string | null) => sql`
          INSERT INTO message_pins (message_id, conversation_id, thread_root_id, member_id, pinned_by, pinned_at)
          VALUES ('m_1', 'c_1', NULL, ${member}, 'p_1', 1)`
        yield* pin(null)
        yield* pin("p_1")
        const secondShared = yield* Effect.flip(pin(null))
        const secondPersonal = yield* Effect.flip(pin("p_1"))
        yield* sql`DELETE FROM messages WHERE id = 'm_1'`
        const left = yield* sql`SELECT 1 FROM message_pins`
        const inbox = yield* sql`
          INSERT INTO inbox_items (id, person_id, kind, actor_id, preview, created_at)
          VALUES ('i_1', 'p_1', 'mention', 'p_1', 'x', 1) RETURNING id, pin`
        return { roles, overwrites, secondShared, secondPersonal, left, inbox }
      }).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })))

      const pin = 1 << 20
      const perms = Object.fromEntries(result.roles.map((r) => [r.id, Number(r.permissions)]))
      expect(perms["ro_mods"]).toBe(manage | other | pin)
      expect(perms["ro_plain"]).toBe(other)
      const ow = result.overwrites.map((o) => [o.scope_id, o.target_id, Number(o.allow), Number(o.deny)])
      expect(ow).toEqual([
        ["r_1", "ro_mods", manage | pin, 0],
        ["r_1", "ro_plain", other, manage],
        ["r_2", "ro_mods", 0, manage],
      ])
      expect(result.secondShared._tag).toBe("SqlError")
      expect(result.secondPersonal._tag).toBe("SqlError")
      // A message removed for good (its thread deleted) takes its pins along.
      expect(result.left).toHaveLength(0)
      expect(result.inbox).toMatchObject([{ id: "i_1", pin: false }])
    }),
  { timeout: 120_000 },
)
