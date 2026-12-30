import { it } from "@effect/vitest"
import { type GroupId, type PersonId, WORKSPACE_RULES } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { makeAdmin, makeTestApp, person } from "../../test/support.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { GroupPermissions } from "../permissions/GroupPermissions.ts"
import { Workspace } from "./Workspace.ts"

const settings = { ...OPEN_SETTINGS, rules: WORKSPACE_RULES, setupCode: "let-me-in-now" }

/** People and Groups written straight to the tables, so this file tests `Workspace` alone and not the sign-up flow. */
const seed = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const permissions = yield* GroupPermissions
  const ids = ["p_owner", "p_member", "p_outsider"] as Array<PersonId>
  for (const id of ids) {
    yield* sql`INSERT INTO accounts (id, kind, handle, display_name, avatar_color) VALUES (${id}, 'person', ${id}, ${id}, 'red')`
    yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES (${id}, ${`${id}@a.a`}, 'x', 1)`
  }
  const [owner, member, outsider] = ids as [PersonId, PersonId, PersonId]
  const [home, other] = ["g_home", "g_other"] as [GroupId, GroupId]
  for (const id of [home, other]) {
    yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES (${id}, ${id}, ${owner}, 1)`
    yield* permissions.seedRoles(id)
  }
  for (const [group, who] of [
    [home, owner],
    [home, member],
    [other, outsider],
  ] as const)
    yield* sql`INSERT INTO group_members (group_id, member_id, role, joined_at) VALUES (${group}, ${who}, 'member', 1)`
  return { owner, member, outsider, home, other }
})

it.layer(makeTestApp(PhotoStore.layerMemory), { timeout: "60 seconds" })("an open server", (it) => {
  it.effect("keeps nobody out and needs no owner", () =>
    Effect.gen(function* () {
      const w = yield* Workspace
      const ann = yield* person("ann")
      expect(yield* w.needsSetup).toBe(false)
      expect(yield* w.allowed(ann.id)).toBe(true)
      expect(yield* w.mine(ann.id)).toEqual({
        owner: false,
        admin: false,
        canCreateGroups: true,
        canCreateBots: true,
        homeGroupId: null,
      })
    }),
  )
})

it.layer(
  makeTestApp(PhotoStore.layerMemory, {
    owner: { ...settings, rules: { ...WORKSPACE_RULES, createBots: "admins" } },
  }),
  { timeout: "60 seconds" },
)("a workspace", (it) => {
  it.effect("is claimed once; then only its Group's members may come in, and its admins make Bots", () =>
    Effect.gen(function* () {
      const w = yield* Workspace
      expect(yield* w.needsSetup).toBe(true)
      expect(yield* w.checkSetupCode("wrong")).toBe(false)
      expect(yield* w.checkSetupCode(" let-me-in-now ")).toBe(true)
      const { owner, member, outsider, home, other } = yield* seed
      expect(yield* w.claim(owner, home)).toBe(true)
      expect(yield* w.claim(outsider, other)).toBe(false)
      expect(yield* w.checkSetupCode("let-me-in-now")).toBe(false)
      expect(yield* w.allowed(member)).toBe(true)
      expect(yield* w.allowed(outsider)).toBe(false)
      expect(yield* w.shows(home)).toBe(true)
      expect(yield* w.shows(other)).toBe(false)
      expect((yield* w.mine(owner)).owner).toBe(true)
      expect((yield* w.mine(member)).canCreateBots).toBe(false)
      yield* makeAdmin(home, member)
      expect((yield* w.mine(member)).canCreateBots).toBe(true)
      expect((yield* w.mine(member)).canCreateGroups).toBe(false)
    }),
  )
})

it.layer(
  makeTestApp(PhotoStore.layerMemory, {
    owner: { ...settings, rules: { ...WORKSPACE_RULES, createGroups: "owner", adminsCreateGroups: true } },
  }),
  { timeout: "60 seconds" },
)("a workspace whose admins make Groups", (it) => {
  it.effect("shows the other Groups, and still lets in only who is in the main one", () =>
    Effect.gen(function* () {
      const w = yield* Workspace
      const { owner, member, outsider, home, other } = yield* seed
      yield* w.claim(owner, home)
      expect([yield* w.shows(home), yield* w.shows(other)]).toEqual([true, true])
      expect(yield* w.allowed(outsider)).toBe(false)
      expect(yield* w.mine(owner)).toMatchObject({ owner: true, admin: true, canCreateGroups: true })
      expect(yield* w.mine(member)).toMatchObject({ admin: false, canCreateGroups: false })
      yield* makeAdmin(home, member)
      expect(yield* w.mine(member)).toMatchObject({ owner: false, admin: true, canCreateGroups: true })
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO deleted_groups (deleted_group_id, deleted_at) VALUES (${other}, 1)`
      expect(yield* w.shows(other)).toBe(false)
    }),
  )
})
