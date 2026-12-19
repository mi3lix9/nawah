import { it } from "@effect/vitest"
import type { LiveEvent, Permission, PersonId, RoomId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { flush, groupWith, listen, person, send, TestApp } from "../../test/support.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { GroupPermissions, inRoom } from "../permissions/GroupPermissions.ts"
import { asMember } from "../util.ts"
import { GroupService } from "./GroupService.ts"
import { OverwriteService } from "./OverwriteService.ts"
import { RoleService } from "./RoleService.ts"

const tag = <A, E>(e: Effect.Effect<A, E>) => Effect.map(Effect.flip(e), (f) => (f as { _tag: string })._tag)
const view = (e: ReadonlyArray<LiveEvent>, t: LiveEvent["_tag"]) => e.filter((x) => x._tag === t)

it.layer(TestApp, { timeout: 120_000 })("Overwrites and private rooms", (it) => {
  it.effect("a private room is listed only for the people and roles picked, and the maker", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const roles = yield* RoleService
      const {
        people: [ann, ben, cat, dan],
        group,
      } = yield* groupWith(["ann", "ben", "cat", "dan"])
      // ben (an admin-less member) makes the room, so the maker clause matters.
      const maker = yield* roles.create(ann!.id, group.id, {
        name: "Makers",
        color: null,
        permissions: ["ManageRooms"],
        mentionable: false,
        hoist: false,
      })
      yield* roles.assign(ann!.id, group.id, ben!.id, maker.id, true)
      const crew = yield* roles.create(ann!.id, group.id, {
        name: "Crew",
        color: null,
        permissions: [],
        mentionable: false,
        hoist: false,
      })
      yield* roles.assign(ann!.id, group.id, cat!.id, crew.id, true)
      yield* groups.createRoom(ben!.id, group.id, "secret", null, null, null, {
        roleIds: [crew.id],
        memberIds: [],
      })
      const names = (me: PersonId) => groups.get(me, group.id).pipe(Effect.map((g) => g.rooms.map((r) => r.room.name)))
      expect(yield* names(ben!.id)).toEqual(["general", "secret"])
      expect(yield* names(cat!.id)).toEqual(["general", "secret"])
      expect(yield* names(ann!.id)).toEqual(["general", "secret"]) // the owner sees everything
      expect(yield* names(dan!.id)).toEqual(["general"])
      // myPermissions travel with each room I can see.
      const seen = (yield* groups.get(cat!.id, group.id)).rooms.find((r) => r.room.name === "secret")!
      expect(seen.myPermissions).toContain("ViewRoom")
      expect(seen.myPermissions).toContain("SendMessages")
    }),
  )

  it.effect("a member without ViewRoom can't read, send, or receive messages and Inbox items of the room", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const messages = yield* MessageService
      const inbox = yield* InboxService
      const {
        people: [ann, ben, cat],
        group,
      } = yield* groupWith(["ann", "ben", "cat"])
      const room = yield* groups.createRoom(ann!.id, group.id, "secret", null, null, null, {
        roleIds: [],
        memberIds: [asMember(ben!.id)],
      })
      const benEvents = yield* listen(ben!.id)
      const catEvents = yield* listen(cat!.id)
      const first = yield* send(ann!.id, room.conversationId, `hello @${ben!.handle} and @${cat!.handle}`)
      yield* flush
      // cat reads nothing, is told nothing
      expect((yield* Effect.flip(messages.list(cat!.id, room.conversationId, null, 10)))._tag).toBe("Forbidden")
      expect(
        (yield* Effect.flip(send(cat!.id, room.conversationId, "hi")) as unknown as Effect.Effect<{ _tag: string }>)
          ._tag,
      ).toBe("Forbidden")
      expect(view(catEvents, "MessageUpserted")).toEqual([])
      expect(yield* inbox.list(cat!.id, null, 20)).toEqual([])
      // ben is told, and gets the mention (cat's isn't made: not a participant)
      expect(view(benEvents, "MessageUpserted")).toHaveLength(1)
      expect((yield* inbox.list(ben!.id, null, 20)).map((i) => i.kind)).toEqual(["mention"])
      expect(first.mentions.map((m) => m.memberId)).toEqual([ben!.id])
      // A reply to my message from someone who sees the room doesn't reach a person who can't.
      const catMessage = yield* send(ann!.id, room.conversationId, "second")
      yield* Effect.flip(send(cat!.id, room.conversationId, "x", { replyToId: catMessage.id }))
    }),
  )

  it.effect("overwrites.set on a room: deny ViewRoom takes the room away with events; inherit gives it back", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const overwrites = yield* OverwriteService
      const messages = yield* MessageService
      const inbox = yield* InboxService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben, cat],
        group,
        rooms: [general, other],
      } = yield* groupWith(["ann", "ben", "cat"], ["general", "other"])
      const scope = { kind: "room", id: other!.id } as const
      // An earlier mention in the room sits in ben's Inbox.
      yield* send(ann!.id, other!.conversationId, `ping @${ben!.handle}`)
      expect(yield* inbox.list(ben!.id, null, 20)).toHaveLength(1)
      const events = yield* listen(ben!.id)
      const catEvents = yield* listen(cat!.id)
      const out = yield* overwrites.set(ann!.id, scope, { kind: "member", id: ben!.id }, [], ["ViewRoom"])
      yield* flush
      expect(out).toEqual([{ scope, target: { kind: "member", id: ben!.id }, allow: [], deny: ["ViewRoom"] }])
      // gone: the list, the messages, the Inbox, the cached conversation
      expect((yield* groups.get(ben!.id, group.id)).rooms.map((r) => r.room.id)).toEqual([general!.id])
      expect((yield* Effect.flip(messages.list(ben!.id, other!.conversationId, null, 5)))._tag).toBe("Forbidden")
      expect(yield* inbox.list(ben!.id, null, 20)).toEqual([])
      const rows = yield* sql`SELECT 1 FROM inbox_items WHERE person_id = ${ben!.id}`
      expect(rows).toHaveLength(0)
      expect(view(events, "HomeRowRemoved")).toEqual([
        { _tag: "HomeRowRemoved", conversationId: other!.conversationId, groupId: null },
      ])
      const lastChange = view(events, "GroupChanged").at(-1) as Extract<LiveEvent, { _tag: "GroupChanged" }>
      expect(lastChange.rooms.map((r) => r.id)).toEqual([general!.id])
      // Someone else's list is untouched, and they hear the Group changed too.
      expect((yield* groups.get(cat!.id, group.id)).rooms).toHaveLength(2)
      expect(view(catEvents, "GroupChanged").length).toBeGreaterThan(0)
      // Messages sent now never reach ben.
      yield* send(ann!.id, other!.conversationId, "still there?")
      yield* flush
      expect(view(events, "MessageUpserted")).toEqual([])
      // Inherit again: the room is back, with nothing unread from before.
      expect(yield* overwrites.set(ann!.id, scope, { kind: "member", id: ben!.id }, [], [])).toEqual([])
      expect((yield* groups.get(ben!.id, group.id)).rooms.map((r) => r.room.id)).toEqual([general!.id, other!.id])
      expect(yield* overwrites.get(ann!.id, scope)).toEqual([])
    }),
  )

  it.effect(
    "a Section's overwrites cover its rooms; moving a room out of it, or deleting the Section, undoes that",
    () =>
      Effect.gen(function* () {
        const groups = yield* GroupService
        const overwrites = yield* OverwriteService
        const permissions = yield* GroupPermissions
        const {
          people: [ann, ben],
          group,
          rooms: [, a, b],
        } = yield* groupWith(["ann", "ben"], ["general", "a", "b"])
        const section = yield* groups.createSection(ann!.id, group.id, "Staff area")
        yield* groups.moveRoom(ann!.id, a!.id, section.id, 1)
        yield* groups.moveRoom(ann!.id, b!.id, section.id, 2)
        yield* overwrites.set(
          ann!.id,
          { kind: "section", id: section.id },
          { kind: "member", id: ben!.id },
          [],
          ["ViewRoom"],
        )
        const names = () => groups.get(ben!.id, group.id).pipe(Effect.map((g) => g.rooms.map((r) => r.room.name)))
        expect(yield* names()).toEqual(["general"])
        // a room's own overwrite wins over its Section's
        yield* overwrites.set(ann!.id, { kind: "room", id: b!.id }, { kind: "member", id: ben!.id }, ["ViewRoom"], [])
        expect(yield* names()).toEqual(["general", "b"])
        // out of the Section: it brings no Section overwrites with it
        yield* groups.moveRoom(ann!.id, a!.id, null, 1)
        expect(yield* names()).toEqual(["general", "a", "b"])
        yield* groups.moveRoom(ann!.id, a!.id, section.id, 1)
        expect(yield* names()).toEqual(["general", "b"])
        // deleting the Section drops its overwrites and returns its rooms
        yield* groups.deleteSection(ann!.id, section.id)
        expect(yield* names()).toEqual(["general", "a", "b"])
        expect(yield* permissions.forRoom(a!.id as RoomId, ben!.id)).toContain("ViewRoom")
      }),
  )

  it.effect(
    "roles: an @everyone deny with an allow for a role is what makes a room private; deleting the role closes it",
    () =>
      Effect.gen(function* () {
        const groups = yield* GroupService
        const overwrites = yield* OverwriteService
        const roles = yield* RoleService
        const {
          people: [ann, ben, cat],
          group,
          rooms: [, other],
        } = yield* groupWith(["ann", "ben", "cat"], ["general", "other"])
        const everyone = (yield* roles.list(ann!.id, group.id))[0]!
        const crew = yield* roles.create(ann!.id, group.id, {
          name: "Crew",
          color: null,
          permissions: [],
          mentionable: false,
          hoist: false,
        })
        const scope = { kind: "room", id: other!.id } as const
        yield* overwrites.set(ann!.id, scope, { kind: "role", id: everyone.id }, [], ["ViewRoom"])
        yield* overwrites.set(ann!.id, scope, { kind: "role", id: crew.id }, ["ViewRoom"], [])
        yield* roles.assign(ann!.id, group.id, ben!.id, crew.id, true)
        const count = (me: PersonId) => groups.get(me, group.id).pipe(Effect.map((g) => g.rooms.length))
        expect([yield* count(ben!.id), yield* count(cat!.id)]).toEqual([2, 1])
        yield* roles.assign(ann!.id, group.id, ben!.id, crew.id, false)
        expect(yield* count(ben!.id)).toBe(1)
        yield* roles.assign(ann!.id, group.id, ben!.id, crew.id, true)
        // deleting the role removes its overwrite and with it ben's way in
        yield* roles.remove(ann!.id, crew.id)
        expect(yield* count(ben!.id)).toBe(1)
        expect((yield* overwrites.get(ann!.id, scope)).map((o) => o.target.id)).toEqual([everyone.id])
      }),
  )

  it.effect(
    "deny: ManageRoles is needed; allow only bits you hold; room flags only; no overlap; targets below you",
    () =>
      Effect.gen(function* () {
        const overwrites = yield* OverwriteService
        const roles = yield* RoleService
        const {
          people: [ann, ben, cat],
          group,
          rooms: [room],
        } = yield* groupWith(["ann", "ben", "cat"])
        const scope = { kind: "room", id: room!.id } as const
        const target = { kind: "member", id: cat!.id } as const
        // a plain member
        expect(yield* tag(overwrites.get(ben!.id, scope))).toBe("Forbidden")
        expect(yield* tag(overwrites.set(ben!.id, scope, target, [], ["React"]))).toBe("Forbidden")
        // a manager of roles who lacks ManageMessages and sits below Boss
        const boss = yield* roles.create(ann!.id, group.id, {
          name: "Boss",
          color: null,
          permissions: ["ManageRoles"],
          mentionable: false,
          hoist: false,
        })
        const mgr = yield* roles.create(ann!.id, group.id, {
          name: "Mgr",
          color: null,
          permissions: ["ManageRoles"],
          mentionable: false,
          hoist: false,
        })
        yield* roles.assign(ann!.id, group.id, ben!.id, mgr.id, true)
        yield* roles.assign(ann!.id, group.id, cat!.id, boss.id, true)
        expect(yield* tag(overwrites.set(ben!.id, scope, { kind: "member", id: ann!.id }, [], ["React"]))).toBe(
          "Forbidden",
        )
        expect(yield* tag(overwrites.set(ben!.id, scope, target, [], ["React"]))).toBe("Forbidden") // cat is above ben
        expect(yield* tag(overwrites.set(ben!.id, scope, { kind: "role", id: boss.id }, [], ["React"]))).toBe(
          "Forbidden",
        )
        const self = { kind: "member", id: yield* Effect.succeed(ben!.id) } as const
        expect(yield* tag(overwrites.set(ben!.id, scope, self, [], ["React"]))).toBe("Forbidden") // equal to myself
        // allowing a bit I don't hold
        const low = yield* roles.create(ann!.id, group.id, {
          name: "Low",
          color: null,
          permissions: [],
          mentionable: false,
          hoist: false,
        })
        const lowTarget = { kind: "role", id: low.id } as const
        expect(yield* tag(overwrites.set(ben!.id, scope, lowTarget, ["ManageMessages"], []))).toBe("Forbidden")
        // allow what I hold, deny anything
        expect((yield* overwrites.set(ben!.id, scope, lowTarget, ["React"], ["ManageMessages"]))[0]).toMatchObject({
          allow: ["React"],
          deny: ["ManageMessages"],
        })
        // owner: not a room flag, overlap, unknown scope
        expect(yield* tag(overwrites.set(ann!.id, scope, lowTarget, ["ManageRoles"], []))).toBe("Invalid")
        expect(yield* tag(overwrites.set(ann!.id, scope, lowTarget, ["React"], ["React"]))).toBe("Invalid")
        expect(yield* tag(overwrites.get(ann!.id, { kind: "room", id: "r_none" }))).toBe("NotFound")
        expect(yield* tag(overwrites.set(ann!.id, scope, { kind: "member", id: "p_none" }, [], ["React"]))).toBe(
          "NotFound",
        )
      }),
  )

  it.effect("a denied flag is enforced in the room: SendMessages denied, and the engine answers for it", () =>
    Effect.gen(function* () {
      const overwrites = yield* OverwriteService
      const permissions = yield* GroupPermissions
      const {
        people: [ann, ben],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      yield* overwrites.set(
        ann!.id,
        { kind: "room", id: room!.id },
        { kind: "member", id: ben!.id },
        [],
        ["SendMessages"],
      )
      expect(yield* permissions.forRoom(room!.id as RoomId, ben!.id)).not.toContain("SendMessages")
      expect(yield* permissions.forGroup(group.id, ben!.id)).toContain("SendMessages")
      expect(
        (yield* Effect.flip(send(ben!.id, room!.conversationId, "hi")) as unknown as Effect.Effect<{ message: string }>)
          .message,
      ).toBe("You need the SendMessages permission to do this")
      expect(yield* permissions.require(inRoom(room!.id as RoomId), ann!.id, "SendMessages")).toContain("SendMessages")
    }),
  )

  it.effect(
    "private room by a member who can't see rooms or names a role of another Group is refused; a member leaving drops their overwrites",
    () =>
      Effect.gen(function* () {
        const groups = yield* GroupService
        const sql = yield* SqlClient.SqlClient
        const {
          people: [ann, ben],
          group,
        } = yield* groupWith(["ann", "ben"])
        const other = yield* groupWith(["zed"])
        const foreign = (yield* sql<{
          id: string
        }>`SELECT id FROM group_roles WHERE group_id = ${other.group.id} AND NOT everyone LIMIT 1`)[0]!
        expect(
          yield* tag(
            groups.createRoom(ann!.id, group.id, "x", null, null, null, {
              roleIds: [foreign.id as never],
              memberIds: [],
            }),
          ),
        ).toBe("Invalid")
        expect(
          yield* tag(
            groups.createRoom(ann!.id, group.id, "x", null, null, null, {
              roleIds: [],
              memberIds: [other.owner.id as never],
            }),
          ),
        ).toBe("Invalid")
        const room = yield* groups.createRoom(ann!.id, group.id, "y", null, null, null, {
          roleIds: [],
          memberIds: [asMember(ben!.id)],
        })
        expect(yield* sql`SELECT 1 FROM group_overwrites WHERE scope_id = ${room.id}`).toHaveLength(3)
        yield* groups.leave(ben!.id, group.id)
        expect(yield* sql`SELECT 1 FROM group_overwrites WHERE scope_id = ${room.id}`).toHaveLength(2)
        yield* groups.deleteRoom(ann!.id, room.id)
        expect(yield* sql`SELECT 1 FROM group_overwrites WHERE scope_id = ${room.id}`).toHaveLength(0)
      }),
  )
})
