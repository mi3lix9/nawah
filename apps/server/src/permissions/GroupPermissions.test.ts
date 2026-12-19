import { it } from "@effect/vitest"
import {
  EVERYONE_DEFAULT,
  PERMISSIONS,
  toBits,
  type GroupId,
  type NewContent,
  type Permission,
  type RoomId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient, Statement } from "effect/sql"
import { expect } from "vitest"
import { botWorld, until } from "../../test/bots.ts"
import { flush, groupWith, person, send, TestApp } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { ThreadService } from "../messages/ThreadService.ts"
import { asMember } from "../util.ts"
import { GroupPermissions, inGroup, inRoom } from "./GroupPermissions.ts"

const poll: NewContent = {
  _tag: "poll",
  poll: {
    question: "Lunch?",
    options: [
      { id: "a", text: "Pizza" },
      { id: "b", text: "Sushi" },
    ],
    multiple: false,
    anonymous: false,
  },
}

/** `@everyone` of the Group holds exactly these flags. */
const setEveryone = (groupId: GroupId, flags: ReadonlyArray<Permission>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`UPDATE group_roles SET permissions = ${toBits(flags).toString()}::bigint WHERE group_id = ${groupId} AND everyone`
  })

/** `@everyone` without these flags. */
const withoutFlags = (...flags: Array<Permission>) => EVERYONE_DEFAULT.filter((f) => !flags.includes(f))

/** A role at `position` holding `flags`, given to the members. */
const addRole = (
  groupId: GroupId,
  name: string,
  position: number,
  flags: ReadonlyArray<Permission>,
  members: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const id = `ro_${name}_${position}_${groupId}`
    yield* sql`INSERT INTO group_roles (id, group_id, name, position, permissions, created_at)
               VALUES (${id}, ${groupId}, ${name}, ${position}, ${toBits(flags).toString()}::bigint, 0)`
    for (const m of members)
      yield* sql`INSERT INTO group_member_roles (group_id, member_id, role_id) VALUES (${groupId}, ${m}, ${id})`
    return id
  })

const sorted = (xs: ReadonlyArray<string>) => [...xs].sort()

it.layer(TestApp, { timeout: 120_000 })("GroupPermissions", (it) => {
  it.effect(
    "a new Group has @everyone and Admin; the owner holds everything, a member the defaults, a stranger nothing",
    () =>
      Effect.gen(function* () {
        const permissions = yield* GroupPermissions
        const sql = yield* SqlClient.SqlClient
        const {
          people: [ann, ben],
          group,
          rooms: [room],
        } = yield* groupWith(["ann", "ben"])
        const eve = yield* person("eve")
        const roles = yield* sql<{ name: string; position: number; everyone: boolean; permissions: string }>`
        SELECT name, position, everyone, permissions::text AS permissions FROM group_roles WHERE group_id = ${group.id} ORDER BY position`
        expect(roles).toEqual([
          { name: "@everyone", position: 0, everyone: true, permissions: toBits(EVERYONE_DEFAULT).toString() },
          { name: "Admin", position: 1, everyone: false, permissions: "1" },
        ])
        expect(sorted(yield* permissions.forGroup(group.id, ann!.id))).toEqual(sorted(PERMISSIONS))
        expect(sorted(yield* permissions.forGroup(group.id, ben!.id))).toEqual(sorted(EVERYONE_DEFAULT))
        expect(yield* permissions.forGroup(group.id, eve.id)).toEqual([])
        expect(sorted(yield* permissions.forRoom(room!.id, ann!.id))).toEqual(sorted(PERMISSIONS))
        expect(sorted(yield* permissions.forRoom(room!.id, ben!.id))).toEqual(sorted(EVERYONE_DEFAULT))
        expect(yield* permissions.forRoom(room!.id, eve.id)).toEqual([])
        expect((yield* Effect.flip(permissions.forGroup("g_nope" as GroupId, ann!.id)))._tag).toBe("NotFound")
        expect((yield* Effect.flip(permissions.forRoom("r_nope" as RoomId, ann!.id)))._tag).toBe("NotFound")
      }),
  )

  it.effect("roles add up; Administrator is everything; the label follows the roles", () =>
    Effect.gen(function* () {
      const permissions = yield* GroupPermissions
      const {
        people: [ann, ben, cy],
        group,
      } = yield* groupWith(["ann", "ben", "cy"])
      yield* addRole(group.id, "Mods", 2, ["ManageThreads", "ManageMessages"], [ben!.id])
      yield* addRole(group.id, "Editors", 3, ["ManageRooms", "ManageRoles"], [ben!.id])
      const set = yield* permissions.forGroup(group.id, ben!.id)
      expect(sorted(set)).toEqual(
        sorted([...EVERYONE_DEFAULT, "ManageThreads", "ManageMessages", "ManageRooms", "ManageRoles"]),
      )
      expect(yield* permissions.syncMemberRole(group.id, ben!.id)).toBe("admin")
      expect(yield* permissions.syncMemberRole(group.id, cy!.id)).toBe("member")
      expect(yield* permissions.syncMemberRole(group.id, ann!.id)).toBe("owner")
      // Administrator, from the Admin role every Group has.
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO group_member_roles (group_id, member_id, role_id)
                 SELECT ${group.id}, ${cy!.id}, id FROM group_roles WHERE group_id = ${group.id} AND position = 1`
      expect(sorted(yield* permissions.forGroup(group.id, cy!.id))).toEqual(sorted(PERMISSIONS))
      expect(yield* permissions.syncMemberRole(group.id, cy!.id)).toBe("admin")
    }),
  )

  it.effect("require names the missing flag, and tells a stranger from a member without it", () =>
    Effect.gen(function* () {
      const permissions = yield* GroupPermissions
      const {
        people: [ann, ben],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const eve = yield* person("eve")
      expect(yield* permissions.require(inGroup(group.id), ben!.id, "CreateInvites")).toContain("CreateInvites")
      expect(yield* Effect.flip(permissions.require(inGroup(group.id), ben!.id, "ManageGroup"))).toMatchObject({
        _tag: "Forbidden",
        message: expect.stringContaining("ManageGroup"),
      })
      expect(yield* Effect.flip(permissions.require(inRoom(room!.id), ben!.id, "ManageMessages"))).toMatchObject({
        _tag: "Forbidden",
        message: expect.stringContaining("ManageMessages"),
      })
      expect(yield* Effect.flip(permissions.require(inGroup(group.id), eve.id, "CreateInvites"))).toMatchObject({
        _tag: "Forbidden",
        message: "Not a member of this Group",
      })
      yield* permissions.require(inGroup(group.id), ann!.id, "ManageBots")
      expect((yield* Effect.flip(permissions.requireMember(group.id, eve.id)))._tag).toBe("Forbidden")
      expect(yield* permissions.requireMember(group.id, ann!.id)).toMatchObject({ isOwner: true, role: "owner" })
      expect(yield* permissions.requireMember(group.id, ben!.id)).toMatchObject({ isOwner: false, role: "member" })
    }),
  )

  it.effect("hierarchy: top positions, and only strictly above passes", () =>
    Effect.gen(function* () {
      const permissions = yield* GroupPermissions
      const {
        people: [ann, ben, cy, dee],
        group,
      } = yield* groupWith(["ann", "ben", "cy", "dee"])
      yield* addRole(group.id, "Low", 2, [], [ben!.id])
      yield* addRole(group.id, "High", 5, [], [cy!.id])
      expect(yield* permissions.topPosition(group.id, ann!.id)).toBe(Number.POSITIVE_INFINITY)
      expect(yield* permissions.topPosition(group.id, cy!.id)).toBe(5)
      expect(yield* permissions.topPosition(group.id, ben!.id)).toBe(2)
      expect(yield* permissions.topPosition(group.id, dee!.id)).toBe(0)
      const stranger = yield* person("eve")
      expect(yield* permissions.topPosition(group.id, stranger.id)).toBe(0)
      yield* permissions.requireAbove(group.id, cy!.id, ben!.id, "no")
      yield* permissions.requireAbove(group.id, ben!.id, dee!.id, "no")
      yield* permissions.requireAbove(group.id, ann!.id, cy!.id, "no")
      for (const [actor, target] of [
        [ben, cy],
        [ben, ben],
        [dee, dee],
        [cy, ann],
      ] as const)
        expect(
          yield* Effect.flip(permissions.requireAbove(group.id, actor!.id, target!.id, "Not above")),
        ).toMatchObject({
          _tag: "Forbidden",
          message: "Not above",
        })
    }),
  )

  it.effect(
    "a room without ViewRoom has no room flags, and syncRoom takes its participants away and gives them back",
    () =>
      Effect.gen(function* () {
        const permissions = yield* GroupPermissions
        const groups = yield* GroupService
        const sql = yield* SqlClient.SqlClient
        const {
          people: [ann, ben],
          group,
          rooms: [room],
        } = yield* groupWith(["ann", "ben"])
        yield* send(ann!.id, room!.conversationId, "one")
        yield* send(ann!.id, room!.conversationId, "two")
        const participants = () =>
          sql<{ memberId: string; lastReadSeq: number }>`
          SELECT member_id, last_read_seq FROM participants WHERE conversation_id = ${room!.conversationId} ORDER BY member_id`.pipe(
            Effect.map((rows) => rows.map((r) => [r.memberId, r.lastReadSeq])),
          )
        expect(sorted((yield* participants()).map(([m]) => m as string))).toEqual(sorted([ann!.id, ben!.id]))

        // Nothing changed: nothing moves.
        expect(yield* permissions.syncRoom(room!.id)).toMatchObject({ added: [], removed: [] })

        yield* setEveryone(group.id, withoutFlags("ViewRoom"))
        const room_ = yield* permissions.forRoom(room!.id, ben!.id)
        expect(room_).toEqual(expect.arrayContaining(["CreateInvites", "AddBots"]))
        for (const flag of ["ViewRoom", "SendMessages", "UseBots", "React"]) expect(room_).not.toContain(flag)
        // The owner is never locked out.
        expect(sorted(yield* permissions.forRoom(room!.id, ann!.id))).toEqual(sorted(PERMISSIONS))

        expect(yield* permissions.syncRoom(room!.id)).toMatchObject({ added: [], removed: [ben!.id] })
        expect((yield* participants()).map(([m]) => m)).toEqual([ann!.id])
        expect((yield* groups.get(ben!.id, group.id)).rooms).toEqual([])

        // Back: they come back reading from now, not with the history unread.
        yield* setEveryone(group.id, EVERYONE_DEFAULT)
        expect(yield* permissions.syncRoom(room!.id)).toMatchObject({ added: [ben!.id], removed: [] })
        expect(yield* participants()).toContainEqual([ben!.id, 2])
        expect(yield* permissions.syncRoom(room!.id)).toMatchObject({ added: [], removed: [] })
      }),
  )

  it.effect("syncMember follows the member's own rooms; a join starts every message unread", () =>
    Effect.gen(function* () {
      const permissions = yield* GroupPermissions
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann],
        group,
        rooms: [one, two],
      } = yield* groupWith(["ann"], ["one", "two"])
      yield* send(ann!.id, one!.conversationId, "history")
      const late = yield* person("late")
      const invite = yield* groups.createInvite(ann!.id, group.id, 60_000, null)
      yield* groups.join(late.id, invite.code)
      const reads = yield* sql<{ conversationId: string; lastReadSeq: number }>`
        SELECT conversation_id, last_read_seq FROM participants WHERE member_id = ${late.id} ORDER BY conversation_id`
      expect(reads.map((r) => [r.conversationId, r.lastReadSeq]).sort()).toEqual(
        [one!.conversationId, two!.conversationId].map((c) => [c, 0]).sort(),
      )
      expect(yield* permissions.syncMember(group.id, late.id)).toEqual([])
      // Lose one room: only that one moves.
      yield* sql`DELETE FROM participants WHERE member_id = ${late.id} AND conversation_id = ${two!.conversationId}`
      const changed = yield* permissions.syncMember(group.id, late.id)
      expect(changed.map((c) => [c.roomId, c.added])).toEqual([[two!.id, [late.id]]])
    }),
  )

  it.effect("groups.get answers what I may do in the Group and in each room", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"], ["one", "two"])
      const mine = yield* groups.get(ben!.id, group.id)
      expect(sorted(mine.myPermissions)).toEqual(sorted(EVERYONE_DEFAULT))
      expect(mine.rooms.map((r) => sorted(r.myPermissions))).toEqual([
        sorted(EVERYONE_DEFAULT),
        sorted(EVERYONE_DEFAULT),
      ])
      expect(mine.members.map((m) => m.roleIds)).toEqual([[], []])
      expect(sorted((yield* groups.get(ann!.id, group.id)).myPermissions)).toEqual(sorted(PERMISSIONS))
    }),
  )

  it.effect("the Group's checks follow the roles: a role with ManageGroup renames, one without can't", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben, cy],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cy"])
      yield* addRole(group.id, "Namer", 2, ["ManageGroup"], [ben!.id])
      expect((yield* groups.update(ben!.id, group.id, "Crew")).name).toBe("Crew")
      expect(yield* Effect.flip(groups.update(cy!.id, group.id, "Mine"))).toMatchObject({
        message: expect.stringContaining("ManageGroup"),
      })
      // ManageGroup is not ManageRooms.
      expect(yield* Effect.flip(groups.createSection(ben!.id, group.id, "x"))).toMatchObject({
        message: expect.stringContaining("ManageRooms"),
      })
      expect(yield* Effect.flip(groups.updateRoom(ben!.id, room!.id, "renamed", null, undefined))).toMatchObject({
        message: expect.stringContaining("ManageRooms"),
      })
      // Not holding @everyone's CreateInvites any more.
      yield* setEveryone(group.id, withoutFlags("CreateInvites", "AddBots"))
      expect(yield* Effect.flip(groups.createInvite(cy!.id, group.id, 1000, null))).toMatchObject({
        message: expect.stringContaining("CreateInvites"),
      })
      // The owner still can.
      yield* groups.createInvite(ann!.id, group.id, 1000, null)
    }),
  )

  it.effect("removing members goes by position: equal or higher is refused, the owner can't be removed", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben, cy, dee],
        group,
      } = yield* groupWith(["ann", "ben", "cy", "dee"])
      yield* addRole(group.id, "Remover", 2, ["RemoveMembers"], [ben!.id, cy!.id])
      yield* addRole(group.id, "Boss", 4, [], [cy!.id])
      // ben (2) can't remove cy (4) or the owner; can remove dee (0).
      expect((yield* Effect.flip(groups.removeMember(ben!.id, group.id, asMember(cy!.id))))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(groups.removeMember(ben!.id, group.id, asMember(ann!.id))))._tag).toBe("Invalid")
      yield* groups.removeMember(ben!.id, group.id, asMember(dee!.id))
      // cy (4) removes ben (2).
      yield* groups.removeMember(cy!.id, group.id, asMember(ben!.id))
      expect((yield* groups.get(ann!.id, group.id)).members.map((m) => m.memberId).sort()).toEqual(
        [ann!.id, cy!.id].sort(),
      )
    }),
  )

  it.effect(
    "sending in a room needs SendMessages; in a thread SendInThreads, and CreateThreads for the first reply",
    () =>
      Effect.gen(function* () {
        const messages = yield* MessageService
        const {
          people: [ann, ben],
          group,
          rooms: [room],
        } = yield* groupWith(["ann", "ben"])
        const say = (author: string, over: Partial<Parameters<typeof messages.send>[0]> = {}) =>
          messages.send({
            conversationId: room!.conversationId,
            authorId: author,
            body: "hi",
            clientId: null,
            threadRootId: null,
            alsoSentToRoom: false,
            ...over,
          })
        const root = yield* say(ben!.id)

        yield* setEveryone(group.id, withoutFlags("SendMessages"))
        expect(yield* Effect.flip(say(ben!.id))).toMatchObject({
          _tag: "Forbidden",
          message: expect.stringContaining("SendMessages"),
        })
        // The owner is never muted, and a thread reply is another flag.
        yield* say(ann!.id)
        yield* say(ben!.id, { threadRootId: root.id })
        expect(yield* Effect.flip(say(ben!.id, { threadRootId: root.id, alsoSentToRoom: true }))).toMatchObject({
          message: expect.stringContaining("SendMessages"),
        })

        yield* setEveryone(group.id, withoutFlags("SendInThreads"))
        expect(yield* Effect.flip(say(ben!.id, { threadRootId: root.id }))).toMatchObject({
          message: expect.stringContaining("SendInThreads"),
        })

        yield* setEveryone(group.id, withoutFlags("CreateThreads"))
        const fresh = yield* say(ann!.id)
        expect(yield* Effect.flip(say(ben!.id, { threadRootId: fresh.id }))).toMatchObject({
          message: expect.stringContaining("CreateThreads"),
        })
        // The thread already has a reply: joining it needs no CreateThreads.
        yield* say(ann!.id, { threadRootId: fresh.id })
        yield* say(ben!.id, { threadRootId: fresh.id })
      }),
  )

  it.effect("polls need CreatePolls and adding a reaction needs React", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const say = (over: Partial<Parameters<typeof messages.send>[0]>) =>
        messages.send({
          conversationId: room!.conversationId,
          authorId: ben!.id,
          body: "",
          clientId: null,
          threadRootId: null,
          alsoSentToRoom: false,
          ...over,
        })
      const hello = yield* say({ body: "hello", authorId: ann!.id })

      yield* setEveryone(group.id, withoutFlags("CreatePolls", "React"))
      expect(yield* Effect.flip(say({ content: poll }))).toMatchObject({
        message: expect.stringContaining("CreatePolls"),
      })
      expect(yield* Effect.flip(messages.react(ben!.id, hello.id, "👍", true))).toMatchObject({
        message: expect.stringContaining("React"),
      })
      // Taking a reaction back needs nothing.
      yield* messages.react(ben!.id, hello.id, "👍", false)
      yield* say({ content: poll, authorId: ann!.id })
      yield* messages.react(ann!.id, hello.id, "👍", true)

      yield* setEveryone(group.id, EVERYONE_DEFAULT)
      yield* say({ content: poll })
      yield* messages.react(ben!.id, hello.id, "👍", true)
    }),
  )

  it.effect("other people's messages and threads are moderated with ManageMessages and ManageThreads", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const threads = yield* ThreadService
      const {
        people: [ann, ben, cy],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cy"])
      const say = (author: string, over: Partial<Parameters<typeof messages.send>[0]> = {}) =>
        messages.send({
          conversationId: room!.conversationId,
          authorId: author,
          body: "hi",
          clientId: null,
          threadRootId: null,
          alsoSentToRoom: false,
          ...over,
        })
      const mine = yield* say(cy!.id)
      expect(yield* Effect.flip(messages.delete(ben!.id, mine.id))).toMatchObject({
        message: expect.stringContaining("ManageMessages"),
      })
      yield* addRole(group.id, "Cleaners", 2, ["ManageMessages", "ManageThreads"], [ben!.id])
      yield* messages.delete(ben!.id, mine.id)
      // Their own: always.
      yield* messages.delete(cy!.id, (yield* say(cy!.id)).id)

      const root = yield* say(cy!.id)
      yield* say(cy!.id, { threadRootId: root.id })
      const closed = yield* threads.setClosed(ben!.id, root.id, true)
      expect(closed.threadClosedAt).not.toBeNull()
      yield* threads.setClosed(cy!.id, root.id, false)
      // The role goes: only the starter and the owner.
      const sql = yield* SqlClient.SqlClient
      yield* sql`DELETE FROM group_member_roles WHERE group_id = ${group.id} AND member_id = ${ben!.id}`
      expect(yield* Effect.flip(threads.setClosed(ben!.id, root.id, true))).toMatchObject({
        message: expect.stringContaining("ManageThreads"),
      })
      yield* threads.setClosed(ann!.id, root.id, true)
      yield* threads.delete(ann!.id, root.id)
    }),
  )

  it.effect("without UseBots a Bot's name stays plain text and starts no turn; with it, it does", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const groups = yield* GroupService
      const ben = yield* person("ben")
      const { group, room } = yield* groups.create(w.owner.id, "Team", "general", [ben.id])
      yield* groups.addBot(w.owner.id, group.id, w.bot.id)

      yield* setEveryone(group.id, withoutFlags("UseBots"))
      const plain = yield* send(ben.id, room.conversationId, `@${w.bot.handle} hello?`)
      expect(plain.mentions).toEqual([])
      expect(plain.body).toContain(w.bot.handle)
      yield* flush
      expect(w.fake.starts()).toHaveLength(0)
      // The owner keeps every permission.
      const owners = yield* send(w.owner.id, room.conversationId, `@${w.bot.handle} hello!`)
      expect(owners.mentions).toHaveLength(1)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )

      yield* setEveryone(group.id, EVERYONE_DEFAULT)
      const mentioned = yield* send(ben.id, room.conversationId, `@${w.bot.handle} hello?`)
      expect(mentioned.mentions).toHaveLength(1)
    }),
  )

  it.effect("announce asks for one home row query for each person, however many Groups moved for them", () =>
    Effect.gen(function* () {
      const permissions = yield* GroupPermissions
      const worlds = yield* Effect.forEach([1, 2, 3, 4], () => groupWith(["owner"]))
      const ben = yield* person("ben")
      const groups = yield* GroupService
      for (const w of worlds)
        yield* groups.join(ben.id, (yield* groups.createInvite(w.owner.id, w.group.id, 3_600_000, null)).code)
      const syncs = worlds.map((w) => ({
        roomId: w.rooms[0]!.id,
        groupId: w.group.id,
        conversationId: w.rooms[0]!.conversationId,
        added: [asMember(ben.id)],
        removed: [],
      }))
      let queries = 0
      yield* permissions.announce(syncs).pipe(
        Effect.provideService(Statement.CurrentTransformer, (self) =>
          Effect.sync(() => {
            queries++
            return self
          }),
        ),
      )
      expect(queries).toBe(1)
    }),
  )
})
