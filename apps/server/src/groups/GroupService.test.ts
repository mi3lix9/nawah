import { it } from "@effect/vitest"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { groupWith, person, send, TestApp } from "../../test/support.ts"
import { MessageService } from "../messages/MessageService.ts"
import { GroupService } from "./GroupService.ts"

it.layer(TestApp, { timeout: 120_000 })("GroupService", (it) => {
  it.effect("a new Group has its first room; a second room is visible to everyone", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben],
        group,
        rooms: [first],
      } = yield* groupWith(["ann", "ben"])
      const second = yield* groups.createRoom(ann!.id, group.id, "random", null, "chatter")
      const view = yield* groups.get(ben!.id, group.id)
      expect(view.rooms.map((r) => r.room.name)).toEqual(["general", "random"])
      expect(view.me.role).toBe("member")
      expect(view.members.map((m) => m.role).sort()).toEqual(["member", "owner"])
      expect(first!.conversationId).not.toBe(second.conversationId)
      // The new room's conversation already has both members in it.
      expect(yield* send(ben!.id, second.conversationId, "first!")).toMatchObject({ seq: 1 })
      // Names are unique within a Group.
      expect((yield* Effect.flip(groups.createRoom(ann!.id, group.id, "random", null, null)))._tag).toBe("Conflict")
    }),
  )

  it.effect("someone who joins later is in every room, old and new", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const messages = yield* MessageService
      const {
        people: [ann],
        group,
        rooms: [one, two],
      } = yield* groupWith(["ann"], ["one", "two"])
      const late = yield* person("late")
      const invite = yield* groups.createInvite(ann!.id, group.id, 60_000, null)
      yield* groups.join(late.id, invite.code)
      expect(yield* messages.list(late.id, one!.conversationId, null, 10)).toEqual([])
      expect(yield* messages.list(late.id, two!.conversationId, null, 10)).toEqual([])
    }),
  )

  it.effect("invite: expired", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const { owner, group } = yield* groupWith(["ann"])
      const joiner = yield* person("joiner")
      const invite = yield* groups.createInvite(owner.id, group.id, 60_000, null)
      yield* TestClock.adjust(60_001)
      expect(yield* Effect.flip(groups.join(joiner.id, invite.code))).toMatchObject({
        _tag: "Invalid",
        message: "This invite has expired",
      })
      expect((yield* Effect.flip(groups.previewInvite(invite.code)))._tag).toBe("Invalid")
    }),
  )

  it.effect("invite: used up", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const { owner, group } = yield* groupWith(["ann"])
      const [one, two] = yield* Effect.all([person("one"), person("two")])
      const invite = yield* groups.createInvite(owner.id, group.id, 60_000, 1)
      yield* groups.join(one.id, invite.code)
      expect(yield* Effect.flip(groups.join(two.id, invite.code))).toMatchObject({
        _tag: "Invalid",
        message: "This invite has been used up",
      })
      expect((yield* Effect.flip(groups.get(two.id, group.id)))._tag).toBe("Forbidden")
    }),
  )

  it.effect("invite: of two people racing for the last use, exactly one gets in", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const { owner, group } = yield* groupWith(["ann"])
      const racers = yield* Effect.all([person("r1"), person("r2"), person("r3")])
      const invite = yield* groups.createInvite(owner.id, group.id, 60_000, 1)
      const results = yield* Effect.all(
        racers.map((p) => Effect.result(groups.join(p.id, invite.code))),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
      const [row] = yield* sql<{ uses: number }>`SELECT uses FROM invites WHERE code = ${invite.code}`
      expect(row!.uses).toBe(1)
      const [{ n }] = (yield* sql<{
        n: number
      }>`SELECT count(*)::int AS n FROM group_members WHERE group_id = ${group.id}`) as [{ n: number }]
      expect(n).toBe(2)
    }),
  )

  it.effect("invite: already a member, and unknown code", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const invite = yield* groups.createInvite(ann!.id, group.id, 60_000, 5)
      expect((yield* Effect.flip(groups.join(ben!.id, invite.code)))._tag).toBe("Conflict")
      // A failed join doesn't burn a use.
      const sql = yield* SqlClient.SqlClient
      expect((yield* sql<{ uses: number }>`SELECT uses FROM invites WHERE code = ${invite.code}`)[0]!.uses).toBe(0)
      expect((yield* Effect.flip(groups.join(ben!.id, "nope")))._tag).toBe("NotFound")
    }),
  )

  it.effect("deny: members can't change the structure; non-members can't see or invite", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [, ben],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const eve = yield* person("eve")
      const denied = yield* Effect.all([
        Effect.flip(groups.createRoom(ben!.id, group.id, "mine", null, null)),
        Effect.flip(groups.createSection(ben!.id, group.id, "Section")),
        Effect.flip(groups.updateRoom(ben!.id, room!.id, "renamed", null)),
        Effect.flip(groups.moveRoom(ben!.id, room!.id, null, 5)),
        Effect.flip(groups.get(eve.id, group.id)),
        Effect.flip(groups.members(eve.id, group.id)),
        Effect.flip(groups.createInvite(eve.id, group.id, 60_000, null)),
        Effect.flip(groups.createRoom(eve.id, group.id, "mine", null, null)),
      ])
      expect(denied.map((e) => e._tag)).toEqual(Array(8).fill("Forbidden"))
      expect((yield* Effect.flip(groups.get(eve.id, "g_missing" as never)))._tag).toBe("NotFound")
    }),
  )

  it.effect("leave and remove: the owner stays; an admin-less member can't remove others", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben, cy],
        group,
      } = yield* groupWith(["ann", "ben", "cy"])
      expect((yield* Effect.flip(groups.leave(ann!.id, group.id)))._tag).toBe("Invalid")
      expect((yield* Effect.flip(groups.removeMember(ben!.id, group.id, cy!.id as never)))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(groups.removeMember(ann!.id, group.id, ann!.id as never)))._tag).toBe("Invalid")
      yield* groups.removeMember(ann!.id, group.id, cy!.id as never)
      expect((yield* Effect.flip(groups.get(cy!.id, group.id)))._tag).toBe("Forbidden")
      yield* groups.leave(ben!.id, group.id)
      expect((yield* groups.get(ann!.id, group.id)).members).toHaveLength(1)
    }),
  )

  it.effect("a Bot can be added only by its owner (reads the bots table)", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      yield* sql`INSERT INTO connectors (id, owner_id, name, token_hash, created_at) VALUES ('k_1', ${ann!.id}, 'laptop', ${`h${ann!.id}`}, 0)`
      yield* sql`INSERT INTO accounts (id, kind, handle, display_name) VALUES (${`b_${ann!.id}`}, 'bot', ${`bot_${ann!.handle}`}, 'Helper')`
      yield* sql`INSERT INTO bots (id, owner_id, connector_id, t3_project_id, t3_project_name, reply_in, created_at)
                 VALUES (${`b_${ann!.id}`}, ${ann!.id}, 'k_1', 'p1', 'proj', 'mention', 0)`
      const botId = `b_${ann!.id}` as never
      expect((yield* Effect.flip(groups.addBot(ben!.id, group.id, botId)))._tag).toBe("Forbidden")
      const member = yield* groups.addBot(ann!.id, group.id, botId)
      expect(member.memberId).toBe(botId)
      expect((yield* Effect.flip(groups.addBot(ann!.id, group.id, botId)))._tag).toBe("Conflict")
      const members = yield* groups.members(ben!.id, group.id)
      expect(members.bots.map((b) => b.bot.displayName)).toEqual(["Helper"])
      expect(members.bots[0]!.status.state).toBe("off")
    }),
  )

  it.effect("a join racing createRoom never leaves a member out of the new room (24 rounds)", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann],
        group,
      } = yield* groupWith(["ann"])
      const invite = yield* groups.createInvite(ann!.id, group.id, 3_600_000, null)
      const joiners = yield* Effect.forEach(
        Array.from({ length: 24 }, (_, i) => i),
        () => person("joiner"),
      )
      yield* Effect.forEach(
        joiners,
        (joiner, i) =>
          Effect.all(
            [groups.join(joiner.id, invite.code), groups.createRoom(ann!.id, group.id, `race-${i}`, null, null)],
            { concurrency: "unbounded" },
          ),
        { concurrency: 1 },
      )
      const missing = yield* sql<{ memberId: string; roomId: string }>`
        SELECT m.member_id, r.id AS room_id FROM group_members m JOIN rooms r ON r.group_id = m.group_id
        WHERE m.group_id = ${group.id}
          AND NOT EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = r.conversation_id AND p.member_id = m.member_id)`
      expect(missing).toEqual([])
    }),
  )

  it.effect("8 concurrent createRoom of one name: one room, seven Conflicts, no shared position", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const { owner, group } = yield* groupWith(["ann"])
      const results = yield* Effect.all(
        Array.from({ length: 8 }, () => Effect.exit(groups.createRoom(owner.id, group.id, "dup", null, null))),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
      const failures = results.flatMap((r) => (r._tag === "Failure" ? [String(r.cause)] : []))
      expect(failures).toHaveLength(7)
      expect(failures.every((f) => f.includes("Conflict"))).toBe(true)
      expect(yield* sql`SELECT 1 FROM rooms WHERE group_id = ${group.id} AND name = 'dup'`).toHaveLength(1)
      // Different names made at once get different positions.
      yield* Effect.all(
        Array.from({ length: 6 }, (_, i) => groups.createRoom(owner.id, group.id, `r${i}`, null, null)),
        { concurrency: "unbounded" },
      )
      const positions = yield* sql<{ position: number }>`SELECT position FROM rooms WHERE group_id = ${group.id}`
      expect(new Set(positions.map((p) => p.position)).size).toBe(positions.length)
    }),
  )

  it.effect("two renames to one name: one wins, the other is a Conflict (the unique index backs the check)", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const {
        owner,
        group,
        rooms: [a, b],
      } = yield* groupWith(["ann"], ["one", "two"])
      const results = yield* Effect.all(
        [a!, b!].map((r) => Effect.exit(groups.updateRoom(owner.id, r.id, "same", null))),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
      expect(yield* sql`SELECT 1 FROM rooms WHERE group_id = ${group.id} AND name = 'same'`).toHaveLength(1)
      // The index itself refuses a duplicate.
      const direct = yield* Effect.exit(sql`UPDATE rooms SET name = 'same' WHERE group_id = ${group.id}`)
      expect(direct._tag).toBe("Failure")
    }),
  )

  it.effect("a member who leaves while a room is being created is not left in the new room", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const groups = yield* GroupService
      let leaked = 0
      for (let i = 0; i < 25; i++) {
        const {
          people: [ann, ben],
          group,
        } = yield* groupWith(["ann", "ben"])
        yield* Effect.all(
          [groups.leave(ben!.id, group.id), groups.createRoom(ann!.id, group.id, "newroom", null, null)],
          {
            concurrency: "unbounded",
          },
        )
        const [row] = yield* sql<{ n: number }>`
          SELECT count(*)::int AS n FROM participants p JOIN rooms r ON r.conversation_id = p.conversation_id
          WHERE r.group_id = ${group.id} AND p.member_id = ${ben!.id}`
        if (row!.n > 0) leaked++
      }
      expect(leaked).toBe(0)
    }),
  )
})
