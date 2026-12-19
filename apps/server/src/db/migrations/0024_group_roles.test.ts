import { BunServices } from "@effect/platform-bun"
import { PgClient, PgMigrator } from "@effect/sql-pg"
import { it } from "@effect/vitest"
import { EVERYONE_DEFAULT, toBits } from "@nawah/contracts"
import { Effect, Redacted } from "effect"
import { Migrator, SqlClient } from "effect/sql"
import { expect, inject } from "vitest"
import { migrations } from "./index.ts"
import { EVERYONE_BITS_0024 } from "./0024_group_roles.ts"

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

const before = Object.fromEntries(Object.entries(migrations).filter(([k]) => k < "0024"))

it.effect(
  "0024 gives every Group @everyone and Admin, and every admin the Admin role",
  () =>
    Effect.gen(function* () {
      const url = yield* freshDb
      yield* migrate(url, before)
      const result = yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        for (const [id, kind, handle] of [
          ["p_1", "person", "ann"],
          ["p_2", "person", "ben"],
          ["p_3", "person", "cyrus"],
          ["b_1", "bot", "helper"],
        ] as const)
          yield* sql`INSERT INTO accounts (id, kind, handle, display_name) VALUES (${id}, ${kind}, ${handle}, ${handle})`
        for (const id of ["p_1", "p_2", "p_3"])
          yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES (${id}, ${id + "@a.a"}, 'x', 1)`
        // g_1: an owner, an admin, a member and a Bot. g_2: just its owner.
        yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES ('g_1', 'One', 'p_1', 10), ('g_2', 'Two', 'p_3', 20)`
        yield* sql`INSERT INTO group_members (group_id, member_id, role, joined_at) VALUES
        ('g_1', 'p_1', 'owner', 10), ('g_1', 'p_2', 'admin', 11), ('g_1', 'p_3', 'member', 12), ('g_1', 'b_1', 'member', 13),
        ('g_2', 'p_3', 'owner', 20)`

        yield* migrate(url, migrations)

        // This client keeps the columns' snake_case names.
        const roles = yield* sql<{
          group_id: string
          name: string
          position: number
          everyone: boolean
          permissions: string
          created_at: number
        }>`SELECT group_id, name, position, everyone, permissions::text AS permissions, created_at
         FROM group_roles ORDER BY group_id, position`
        const held = yield* sql<{ group_id: string; member_id: string; name: string; position: number }>`
        SELECT mr.group_id, mr.member_id, r.name, r.position
        FROM group_member_roles mr JOIN group_roles r ON r.id = mr.role_id ORDER BY mr.group_id, mr.member_id`
        const labels = yield* sql<{ group_id: string; member_id: string; role: string }>`
        SELECT group_id, member_id, role FROM group_members ORDER BY group_id, member_id`
        const secondEveryone = yield* Effect.flip(
          sql`INSERT INTO group_roles (id, group_id, name, position, everyone, created_at) VALUES ('ro_x', 'g_1', 'Again', 9, true, 0)`,
        )
        const samePosition = yield* Effect.flip(
          sql`INSERT INTO group_roles (id, group_id, name, position, created_at) VALUES ('ro_y', 'g_1', 'Clash', 1, 0)`,
        )
        return { roles, held, labels, secondEveryone, samePosition }
      }).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })))

      expect(result.roles.map((r) => [r.group_id, r.name, r.position, r.everyone, r.permissions])).toEqual([
        ["g_1", "@everyone", 0, true, "452496"],
        ["g_1", "Admin", 1, false, "1"],
        ["g_2", "@everyone", 0, true, "452496"],
        ["g_2", "Admin", 1, false, "1"],
      ])
      // Roles are born with their Group.
      expect(result.roles.map((r) => r.created_at)).toEqual([10, 10, 20, 20])
      // Only the admin holds a role; everyone else holds @everyone by being a member.
      expect(result.held).toEqual([{ group_id: "g_1", member_id: "p_2", name: "Admin", position: 1 }])
      // The label stays as it was.
      expect(result.labels.map((l) => [l.group_id, l.member_id, l.role])).toEqual([
        ["g_1", "b_1", "member"],
        ["g_1", "p_1", "owner"],
        ["g_1", "p_2", "admin"],
        ["g_1", "p_3", "member"],
        ["g_2", "p_3", "owner"],
      ])
      // One @everyone and one role per position, in each Group.
      expect(result.secondEveryone._tag).toBe("SqlError")
      expect(result.samePosition._tag).toBe("SqlError")
    }),
  { timeout: 120_000 },
)

it("what 0024 gives @everyone is what the contract calls today's member rights", () => {
  expect(BigInt(EVERYONE_BITS_0024)).toBe(toBits(EVERYONE_DEFAULT))
})
