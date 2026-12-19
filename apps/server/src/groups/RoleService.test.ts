import { it } from "@effect/vitest"
import { toBits, type GroupId, type Permission, type PersonId, type RoleId } from "@nawah/contracts"
import { Deferred, Effect, Fiber } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { groupWith, person, send, TestApp } from "../../test/support.ts"
import { MessageService } from "../messages/MessageService.ts"
import { GroupPermissions, inGroup } from "../permissions/GroupPermissions.ts"
import { BanService } from "./BanService.ts"
import { asMember } from "../util.ts"
import { GroupService } from "./GroupService.ts"
import { RoleService } from "./RoleService.ts"

/** A role made by the owner, who may give anything. */
const makeRole = (owner: PersonId, groupId: GroupId, name: string, permissions: ReadonlyArray<Permission>) =>
  Effect.gen(function* () {
    const roles = yield* RoleService
    return yield* roles.create(owner, groupId, { name, color: null, permissions, mentionable: false, hoist: false })
  })

const tag = <A, E>(e: Effect.Effect<A, E>) => Effect.map(Effect.flip(e), (f) => (f as { _tag: string })._tag)

it.layer(TestApp, { timeout: 120_000 })("RoleService", (it) => {
  it.effect("create, list in order, assign and unassign: a role's bits reach the member, and the label follows", () =>
    Effect.gen(function* () {
      const roles = yield* RoleService
      const permissions = yield* GroupPermissions
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const mods = yield* makeRole(ann!.id, group.id, "Mods", ["ManageThreads", "ManageMessages"])
      const admins = yield* makeRole(ann!.id, group.id, "Staff", ["ManageRoles", "ManageRooms"])
      const list = yield* roles.list(ben!.id, group.id)
      // `@everyone` at 0, Admin pushed up by each new role (new roles land at 1).
      expect(list.map((r) => [r.name, r.position])).toEqual([
        ["@everyone", 0],
        ["Staff", 1],
        ["Mods", 2],
        ["Admin", 3],
      ])
      expect(yield* permissions.forGroup(group.id, ben!.id)).not.toContain("ManageMessages")
      const member = yield* roles.assign(ann!.id, group.id, ben!.id, mods.id, true)
      expect(member.roleIds).toEqual([mods.id])
      expect(yield* permissions.forGroup(group.id, ben!.id)).toContain("ManageMessages")
      expect(member.role).toBe("member")
      // ManageRoles with ManageRooms makes the label `admin`.
      expect((yield* roles.assign(ann!.id, group.id, ben!.id, admins.id, true)).role).toBe("admin")
      expect((yield* roles.assign(ann!.id, group.id, ben!.id, admins.id, false)).role).toBe("member")
      expect((yield* roles.assign(ann!.id, group.id, ben!.id, mods.id, false)).roleIds).toEqual([])
      expect(yield* permissions.forGroup(group.id, ben!.id)).not.toContain("ManageMessages")
    }),
  )

  it.effect("a member without ManageRoles can't touch roles or overwrites", () =>
    Effect.gen(function* () {
      const roles = yield* RoleService
      const {
        people: [ann, ben],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const role = yield* makeRole(ann!.id, group.id, "Mods", [])
      const fields = { name: "x", color: null, permissions: [], mentionable: false, hoist: false }
      expect(yield* tag(roles.create(ben!.id, group.id, fields))).toBe("Forbidden")
      expect(yield* tag(roles.update(ben!.id, role.id, { name: "y" }))).toBe("Forbidden")
      expect(yield* tag(roles.remove(ben!.id, role.id))).toBe("Forbidden")
      expect(yield* tag(roles.move(ben!.id, role.id, 1))).toBe("Forbidden")
      expect(yield* tag(roles.assign(ben!.id, group.id, ben!.id, role.id, true))).toBe("Forbidden")
      expect(yield* tag(roles.transferOwnership(ben!.id, group.id, ben!.id))).toBe("Forbidden")
      // A stranger can't even list.
      const eve = yield* person("eve")
      expect(yield* tag(roles.list(eve.id, group.id))).toBe("Forbidden")
      // The message names the missing flag.
      expect(yield* Effect.flip(roles.remove(ben!.id, role.id))).toMatchObject({
        message: "You need the ManageRoles permission to do this",
      })
      expect(room).toBeDefined()
    }),
  )

  it.effect("hierarchy: only roles strictly below your top role, and only bits you hold", () =>
    Effect.gen(function* () {
      const roles = yield* RoleService
      const {
        people: [ann, ben, cat],
        group,
      } = yield* groupWith(["ann", "ben", "cat"])
      // New roles land at the bottom (position 1), so the first made ends highest: Low(1) < Staff(2) < High(3).
      const high = yield* makeRole(ann!.id, group.id, "High", ["BanMembers"])
      const staff = yield* makeRole(ann!.id, group.id, "Staff", ["ManageRoles", "ManageMessages"])
      const low = yield* makeRole(ann!.id, group.id, "Low", ["React"])
      yield* roles.assign(ann!.id, group.id, ben!.id, staff.id, true)
      const asBen = tag

      // edit, delete, move, assign: a role at or above my top is refused.
      expect(yield* asBen(roles.update(ben!.id, staff.id, { name: "Staff2" }))).toBe("Forbidden")
      expect(yield* asBen(roles.update(ben!.id, high.id, { name: "High2" }))).toBe("Forbidden")
      expect(yield* asBen(roles.remove(ben!.id, high.id))).toBe("Forbidden")
      expect(yield* asBen(roles.assign(ben!.id, group.id, cat!.id, high.id, true))).toBe("Forbidden")
      expect(yield* asBen(roles.assign(ben!.id, group.id, cat!.id, staff.id, true))).toBe("Forbidden")
      expect(yield* asBen(roles.move(ben!.id, low.id, 3))).toBe("Forbidden")
      // Below me it works.
      expect((yield* roles.update(ben!.id, low.id, { name: "Lower", mentionable: true })).name).toBe("Lower")
      expect((yield* roles.assign(ben!.id, group.id, cat!.id, low.id, true)).roleIds).toEqual([low.id])

      // Bits I don't hold: on create, on an update, and on a role I assign.
      const fields = { name: "Spicy", color: null, mentionable: false, hoist: false }
      expect(yield* asBen(roles.create(ben!.id, group.id, { ...fields, permissions: ["BanMembers"] }))).toBe(
        "Forbidden",
      )
      expect(yield* asBen(roles.create(ben!.id, group.id, { ...fields, permissions: ["Administrator"] }))).toBe(
        "Forbidden",
      )
      expect(yield* asBen(roles.update(ben!.id, low.id, { permissions: ["React", "BanMembers"] }))).toBe("Forbidden")
      const held = yield* roles.create(ben!.id, group.id, { ...fields, permissions: ["ManageMessages"] })
      expect(held.position).toBe(1)
      // Taking a bit away from a role below me is fine; so is keeping bits I lack that it already had.
      expect((yield* roles.update(ben!.id, low.id, { permissions: [] })).permissions).toEqual([])
      yield* roles.update(ann!.id, held.id, { permissions: ["ManageMessages", "BanMembers"] })
      expect(yield* asBen(roles.assign(ben!.id, group.id, cat!.id, held.id, true))).toBe("Forbidden")
    }),
  )

  it.effect(
    "@everyone: bits are editable, name, deletion and assignment are not; names are unique and not reserved",
    () =>
      Effect.gen(function* () {
        const roles = yield* RoleService
        const permissions = yield* GroupPermissions
        const {
          people: [ann, ben],
          group,
        } = yield* groupWith(["ann", "ben"])
        const everyone = (yield* roles.list(ann!.id, group.id))[0]!
        expect(everyone.everyone).toBe(true)
        expect(yield* tag(roles.update(ann!.id, everyone.id, { name: "all" }))).toBe("Invalid")
        expect(yield* tag(roles.remove(ann!.id, everyone.id))).toBe("Invalid")
        expect(yield* tag(roles.move(ann!.id, everyone.id, 1))).toBe("Invalid")
        expect(yield* tag(roles.assign(ann!.id, group.id, ben!.id, everyone.id, true))).toBe("Invalid")
        const fields = { color: null, permissions: [], mentionable: false, hoist: false } as const
        expect(yield* tag(roles.create(ann!.id, group.id, { ...fields, name: "Everyone" }))).toBe("Invalid")
        expect(yield* tag(roles.create(ann!.id, group.id, { ...fields, name: "room" }))).toBe("Invalid")
        yield* roles.create(ann!.id, group.id, { ...fields, name: "Mods" })
        expect(yield* tag(roles.create(ann!.id, group.id, { ...fields, name: "mods" }))).toBe("Conflict")
        const edited = yield* roles.update(ann!.id, everyone.id, {
          permissions: everyone.permissions.filter((f) => f !== "React"),
        })
        expect(edited.permissions).not.toContain("React")
        expect(yield* permissions.forGroup(group.id, ben!.id)).not.toContain("React")
      }),
  )

  it.effect("delete: the holders lose it, their label follows, positions stay contiguous", () =>
    Effect.gen(function* () {
      const roles = yield* RoleService
      const permissions = yield* GroupPermissions
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const staff = yield* makeRole(ann!.id, group.id, "Staff", ["ManageRoles", "ManageRooms"])
      const other = yield* makeRole(ann!.id, group.id, "Other", [])
      yield* roles.assign(ann!.id, group.id, ben!.id, staff.id, true)
      expect(
        (yield* (yield* GroupService).get(ann!.id, group.id)).members.find((m) => m.memberId === asMember(ben!.id))
          ?.role,
      ).toBe("admin")
      yield* roles.remove(ann!.id, staff.id)
      const after = yield* roles.list(ann!.id, group.id)
      expect(after.map((r) => [r.name, r.position])).toEqual([
        ["@everyone", 0],
        ["Other", 1],
        ["Admin", 2],
      ])
      expect(yield* permissions.forGroup(group.id, ben!.id)).not.toContain("ManageRoles")
      const view = yield* (yield* GroupService).get(ann!.id, group.id)
      expect(view.members.find((m) => m.memberId === asMember(ben!.id))).toMatchObject({ role: "member", roleIds: [] })
      expect(other.id).toBeDefined()
    }),
  )

  it.effect("move: reorders the roles between, within what you can reach", () =>
    Effect.gen(function* () {
      const roles = yield* RoleService
      const {
        people: [ann],
        group,
      } = yield* groupWith(["ann"])
      const a = yield* makeRole(ann!.id, group.id, "A", [])
      const b = yield* makeRole(ann!.id, group.id, "B", [])
      const c = yield* makeRole(ann!.id, group.id, "C", [])
      // C(1) B(2) A(3) Admin(4)
      const moved = yield* roles.move(ann!.id, c.id, 3)
      expect(moved.map((r) => r.name)).toEqual(["@everyone", "B", "A", "C", "Admin"])
      expect(moved.map((r) => r.position)).toEqual([0, 1, 2, 3, 4])
      expect((yield* roles.move(ann!.id, a.id, 1)).map((r) => r.name)).toEqual(["@everyone", "A", "B", "C", "Admin"])
      expect(b.id).toBeDefined()
    }),
  )

  it.effect("Bots: giving a role to a Bot needs ManageBots too", () =>
    Effect.gen(function* () {
      const roles = yield* RoleService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const staff = yield* makeRole(ann!.id, group.id, "Staff", ["ManageRoles"])
      const target = yield* makeRole(ann!.id, group.id, "Helpers", [])
      yield* roles.assign(ann!.id, group.id, ben!.id, staff.id, true)
      const botId = "b_test_bot"
      yield* sql`INSERT INTO accounts (id, kind, handle, display_name, avatar_color) VALUES (${botId}, 'bot', 'testbot', 'Test', '#000')`
      yield* sql`INSERT INTO group_members (group_id, member_id, role, joined_at) VALUES (${group.id}, ${botId}, 'member', 0)`
      expect(yield* tag(roles.assign(ben!.id, group.id, botId as never, target.id, true))).toBe("Forbidden")
      yield* roles.update(ann!.id, staff.id, { permissions: ["ManageRoles", "ManageBots"] })
      expect((yield* roles.assign(ben!.id, group.id, botId as never, target.id, true)).roleIds).toEqual([target.id])
    }),
  )

  it.effect("transferOwnership: owner only, to a person in the Group; the old owner becomes a member", () =>
    Effect.gen(function* () {
      const roles = yield* RoleService
      const permissions = yield* GroupPermissions
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const eve = yield* person("eve")
      expect(yield* tag(roles.transferOwnership(ann!.id, group.id, ann!.id))).toBe("Invalid")
      expect(yield* tag(roles.transferOwnership(ann!.id, group.id, eve.id))).toBe("NotFound")
      const moved = yield* roles.transferOwnership(ann!.id, group.id, ben!.id)
      expect(moved.ownerId).toBe(ben!.id)
      expect(yield* permissions.requireMember(group.id, ben!.id)).toMatchObject({ isOwner: true, role: "owner" })
      expect(yield* permissions.requireMember(group.id, ann!.id)).toMatchObject({ isOwner: false, role: "member" })
      expect(yield* permissions.forGroup(group.id, ann!.id)).not.toContain("ManageRoles")
      expect(yield* tag(roles.transferOwnership(ann!.id, group.id, ben!.id))).toBe("Forbidden")
    }),
  )

  it.effect("remove and ban: the target's top role must be below yours", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const bans = yield* BanService
      const roles = yield* RoleService
      const {
        people: [ann, ben, cat, dan, eli],
        group,
      } = yield* groupWith(["ann", "ben", "cat", "dan", "eli"])
      const boss = yield* makeRole(ann!.id, group.id, "Boss", ["RemoveMembers", "BanMembers"])
      const mod = yield* makeRole(ann!.id, group.id, "Mod", ["RemoveMembers", "BanMembers"])
      yield* roles.assign(ann!.id, group.id, ben!.id, mod.id, true)
      yield* roles.assign(ann!.id, group.id, cat!.id, mod.id, true)
      yield* roles.assign(ann!.id, group.id, dan!.id, boss.id, true)
      // equal role, higher role, the owner
      expect(yield* tag(groups.removeMember(ben!.id, group.id, asMember(cat!.id)))).toBe("Forbidden")
      expect(yield* tag(bans.ban(ben!.id, group.id, cat!.id, null))).toBe("Forbidden")
      expect(yield* tag(groups.removeMember(ben!.id, group.id, asMember(dan!.id)))).toBe("Forbidden")
      expect(yield* tag(bans.ban(ben!.id, group.id, dan!.id, null))).toBe("Forbidden")
      expect(yield* tag(bans.ban(dan!.id, group.id, ann!.id, null))).toMatch(/Forbidden|Invalid/)
      // above is fine
      yield* bans.ban(dan!.id, group.id, ben!.id, "spam")
      yield* groups.removeMember(dan!.id, group.id, asMember(cat!.id))
      expect(eli).toBeDefined()
    }),
  )

  it.effect("bans: ban removes the member and their join is refused; unban lets them back; bans are listed", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const bans = yield* BanService
      const {
        people: [ann, ben, cat],
        group,
      } = yield* groupWith(["ann", "ben", "cat"])
      // Without BanMembers
      expect(yield* tag(bans.ban(ben!.id, group.id, cat!.id, null))).toBe("Forbidden")
      expect(yield* tag(bans.unban(ben!.id, group.id, cat!.id))).toBe("Forbidden")
      expect(yield* tag(bans.list(ben!.id, group.id, null, 10))).toBe("Forbidden")
      expect(yield* tag(bans.ban(ann!.id, group.id, ann!.id, null))).toBe("Invalid")
      yield* bans.ban(ann!.id, group.id, ben!.id, "spam")
      expect((yield* Effect.flip(groups.get(ben!.id, group.id)))._tag).toBe("Forbidden")
      const invite = yield* groups.createInvite(ann!.id, group.id, 60_000, null)
      expect(yield* Effect.flip(groups.join(ben!.id, invite.code))).toMatchObject({
        _tag: "Forbidden",
        message: "You're banned from this Group",
      })
      const listed = yield* bans.list(ann!.id, group.id, null, 10)
      expect(listed).toMatchObject([{ memberId: ben!.id, by: ann!.id, reason: "spam" }])
      expect(yield* tag(bans.unban(ann!.id, group.id, cat!.id))).toBe("NotFound")
      yield* bans.unban(ann!.id, group.id, ben!.id)
      yield* groups.join(ben!.id, invite.code)
      expect(yield* bans.list(ann!.id, group.id, null, 10)).toEqual([])
    }),
  )

  it.effect("a role's bits are stored as the engine reads them (toBits round trip)", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const permissions = yield* GroupPermissions
      const {
        people: [ann],
        group,
      } = yield* groupWith(["ann"])
      const role = yield* makeRole(ann!.id, group.id, "Mods", ["ManageThreads", "BanMembers"])
      const [row] = yield* sql<{
        permissions: string
      }>`SELECT permissions::text AS permissions FROM group_roles WHERE id = ${role.id}`
      expect(BigInt(row!.permissions)).toBe(toBits(["ManageThreads", "BanMembers"]))
      expect(yield* permissions.require(inGroup(group.id), ann!.id, "BanMembers")).toContain("BanMembers")
      expect(role.id satisfies RoleId).toBeDefined()
    }),
  )

  it.effect("create refuses an actor whose top is @everyone: a new role would sit above them", () =>
    Effect.gen(function* () {
      const roles = yield* RoleService
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const [everyone] = yield* roles.list(ann!.id, group.id)
      yield* roles.update(ann!.id, everyone!.id, { permissions: ["ViewRoom", "SendMessages", "ManageRoles"] })
      const made = yield* tag(
        roles.create(ben!.id, group.id, {
          name: "Above",
          color: null,
          permissions: [],
          mentionable: false,
          hoist: false,
        }),
      )
      expect(made).toBe("Forbidden")
      expect((yield* roles.list(ann!.id, group.id)).map((r) => r.name)).not.toContain("Above")
    }),
  )

  it.effect("every role change and room sync waits for the Group's lock before it reads anything", () =>
    Effect.gen(function* () {
      const roles = yield* RoleService
      const permissions = yield* GroupPermissions
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const ops: Array<readonly [string, () => Effect.Effect<unknown, unknown, RoleService | GroupPermissions>]> = []
      for (const name of ["u", "r", "m", "a"]) {
        const role = yield* makeRole(ann!.id, group.id, `role-${name}`, ["ManageMessages"])
        if (name === "u") ops.push(["update", () => roles.update(ann!.id, role.id, { hoist: true })])
        if (name === "r") ops.push(["remove", () => roles.remove(ann!.id, role.id)])
        if (name === "m") ops.push(["move", () => roles.move(ann!.id, role.id, 1)])
        if (name === "a") ops.push(["assign", () => roles.assign(ann!.id, group.id, ben!.id, role.id, true)])
      }
      ops.push(["syncRoom", () => permissions.syncRoom(room!.id)])
      for (const [name, op] of ops) {
        const locked = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        yield* Effect.forkScoped(
          sql.withTransaction(
            Effect.gen(function* () {
              yield* sql`SELECT 1 FROM groups WHERE id = ${group.id} FOR UPDATE`
              yield* Deferred.succeed(locked, undefined)
              yield* Deferred.await(release)
            }),
          ),
        )
        yield* Deferred.await(locked)
        let done = false
        const fiber = yield* Effect.forkScoped(
          Effect.tap(Effect.exit(op()), () => Effect.sync(() => void (done = true))),
        )
        yield* Effect.promise(() => Bun.sleep(300))
        expect(done, `${name} ran while the Group was locked`).toBe(false)
        yield* Deferred.succeed(release, undefined)
        yield* Effect.promise(() => Bun.sleep(50))
        yield* Fiber.join(fiber)
        expect(done, `${name} finishes once the lock is free`).toBe(true)
      }
    }),
  )

  it.effect("removing a Bot needs ManageBots on top of RemoveMembers", () =>
    Effect.gen(function* () {
      const roles = yield* RoleService
      const groups = yield* GroupService
      const w = yield* botWorld()
      const ben = yield* person("ben")
      const { group } = yield* groups.create(w.owner.id, "Team", "general", [ben.id])
      yield* groups.addBot(w.owner.id, group.id, w.bot.id)
      const remover = yield* makeRole(w.owner.id, group.id, "Remover", ["RemoveMembers"])
      yield* roles.assign(w.owner.id, group.id, ben.id, remover.id, true)
      expect(yield* tag(groups.removeMember(ben.id, group.id, asMember(w.bot.id)))).toBe("Forbidden")
      const botsRole = yield* makeRole(w.owner.id, group.id, "Bot wrangler", ["ManageBots"])
      yield* roles.assign(w.owner.id, group.id, ben.id, botsRole.id, true)
      yield* groups.removeMember(ben.id, group.id, asMember(w.bot.id))
    }),
  )

  it.effect("editing your own message in a room needs SendMessages there", () =>
    Effect.gen(function* () {
      const roles = yield* RoleService
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const sent = yield* send(ben!.id, room!.conversationId, "first")
      const [everyone] = yield* roles.list(ann!.id, group.id)
      yield* roles.update(ann!.id, everyone!.id, { permissions: ["ViewRoom", "React"] })
      expect(yield* tag(messages.edit(ben!.id, sent.id, "second"))).toBe("Forbidden")
    }),
  )
})
