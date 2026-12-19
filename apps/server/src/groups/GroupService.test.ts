import { it } from "@effect/vitest"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { MAX_PHOTO_BYTES, type GroupPhoto } from "@nawah/contracts"
import { flush, groupWith, listen, makeAdmin, person, send, TestApp } from "../../test/support.ts"
import { MessageService } from "../messages/MessageService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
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
      const second = yield* groups.createRoom(ann!.id, group.id, "random", null, "chatter", null)
      const view = yield* groups.get(ben!.id, group.id)
      expect(view.rooms.map((r) => r.room.name)).toEqual(["general", "random"])
      expect(view.me.role).toBe("member")
      expect(view.members.map((m) => m.role).sort()).toEqual(["member", "owner"])
      expect(first!.conversationId).not.toBe(second.conversationId)
      // The new room's conversation already has both members in it.
      expect(yield* send(ben!.id, second.conversationId, "first!")).toMatchObject({ seq: 1 })
      // Names are unique within a Group.
      expect((yield* Effect.flip(groups.createRoom(ann!.id, group.id, "random", null, null, null)))._tag).toBe(
        "Conflict",
      )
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
      // Only the notice of their own join, in the first room.
      expect((yield* messages.list(late.id, one!.conversationId, null, 10)).map((m) => m.kind)).toEqual(["system"])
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
        Effect.flip(groups.createRoom(ben!.id, group.id, "mine", null, null, null)),
        Effect.flip(groups.createSection(ben!.id, group.id, "Section")),
        Effect.flip(groups.updateRoom(ben!.id, room!.id, "renamed", null, null)),
        Effect.flip(groups.moveRoom(ben!.id, room!.id, null, 5)),
        Effect.flip(groups.get(eve.id, group.id)),
        Effect.flip(groups.members(eve.id, group.id)),
        Effect.flip(groups.createInvite(eve.id, group.id, 60_000, null)),
        Effect.flip(groups.createRoom(eve.id, group.id, "mine", null, null, null)),
      ])
      expect(denied.map((e) => e._tag)).toEqual(Array(8).fill("Forbidden"))
      expect((yield* Effect.flip(groups.get(eve.id, "g_missing" as never)))._tag).toBe("NotFound")
    }),
  )

  it.effect("rooms: an icon is set, changed and cleared; sections are renamed and deleted, their rooms kept", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben],
        group,
        rooms: [general],
      } = yield* groupWith(["ann", "ben"])
      const made = yield* groups.createRoom(ann!.id, group.id, "plans", null, null, "📅")
      expect(made.icon).toBe("📅")
      const changed = yield* groups.updateRoom(ann!.id, general!.id, "general", "hi", "💬")
      expect(changed).toMatchObject({ name: "general", topic: "hi", icon: "💬" })
      const section = yield* groups.createSection(ann!.id, group.id, "Team")
      yield* groups.moveRoom(ann!.id, made.id, section.id, made.position)
      expect(yield* groups.updateSection(ann!.id, section.id, "Crew")).toMatchObject({ name: "Crew" })
      let view = yield* groups.get(ben!.id, group.id)
      expect(view.sections.map((x) => x.name)).toEqual(["Crew"])
      expect(view.rooms.map((r) => [r.room.name, r.room.icon, r.room.sectionId])).toEqual([
        ["general", "💬", null],
        ["plans", "📅", section.id],
      ])
      // An app from before icons sends no icon: the icon stays.
      expect((yield* groups.updateRoom(ann!.id, general!.id, "general", "hi", undefined)).icon).toBe("💬")
      yield* groups.updateRoom(ann!.id, general!.id, "general", "hi", null)
      yield* groups.deleteSection(ann!.id, section.id)
      view = yield* groups.get(ben!.id, group.id)
      expect(view.sections).toEqual([])
      expect(view.rooms.map((r) => [r.room.name, r.room.icon, r.room.sectionId])).toEqual([
        ["general", null, null],
        ["plans", "📅", null],
      ])
      expect((yield* Effect.flip(groups.updateSection(ann!.id, section.id, "Gone")))._tag).toBe("NotFound")
    }),
  )

  it.effect("deny: a member, or someone in another Group, can't rename or delete a section", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const other = yield* groupWith(["olga"])
      const section = yield* groups.createSection(ann!.id, group.id, "Team")
      const denied = yield* Effect.all([
        Effect.flip(groups.updateSection(ben!.id, section.id, "Mine")),
        Effect.flip(groups.deleteSection(ben!.id, section.id)),
        Effect.flip(groups.updateSection(other.owner.id, section.id, "Mine")),
        Effect.flip(groups.deleteSection(other.people[0]!.id, section.id)),
      ])
      expect(denied.map((e) => e._tag)).toEqual(Array(4).fill("Forbidden"))
      expect((yield* groups.get(ben!.id, group.id)).sections.map((x) => x.name)).toEqual(["Team"])
    }),
  )

  it.effect("delete a room: its messages go, the other rooms stay", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const messages = yield* MessageService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        group,
        rooms: [one, two],
      } = yield* groupWith(["ann", "ben"], ["one", "two"])
      yield* send(ben!.id, two!.conversationId, "bye")
      yield* groups.deleteRoom(ann!.id, two!.id)
      expect((yield* groups.get(ben!.id, group.id)).rooms.map((r) => r.room.name)).toEqual(["one"])
      expect((yield* Effect.flip(messages.list(ben!.id, two!.conversationId, null, 10)))._tag).toBe("NotFound")
      const left = yield* sql`SELECT 1 FROM messages WHERE conversation_id = ${two!.conversationId}
                              UNION ALL SELECT 1 FROM conversations WHERE id = ${two!.conversationId}`
      expect(left).toEqual([])
      expect((yield* Effect.flip(groups.deleteRoom(ann!.id, two!.id)))._tag).toBe("NotFound")
      // The last room stays.
      expect((yield* Effect.flip(groups.deleteRoom(ann!.id, one!.id)))._tag).toBe("Invalid")
      expect((yield* groups.get(ben!.id, group.id)).rooms).toHaveLength(1)
    }),
  )

  it.effect("deny: a member, or someone in another Group, can't delete a room", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben],
        group,
        rooms: [, two],
      } = yield* groupWith(["ann", "ben"], ["one", "two"])
      const other = yield* groupWith(["olga"])
      const denied = yield* Effect.all([
        Effect.flip(groups.deleteRoom(ben!.id, two!.id)),
        Effect.flip(groups.deleteRoom(other.owner.id, two!.id)),
      ])
      expect(denied.map((e) => e._tag)).toEqual(["Forbidden", "Forbidden"])
      expect((yield* groups.get(ann!.id, group.id)).rooms).toHaveLength(2)
    }),
  )

  it.effect("two deletes racing for the last two rooms: one wins, one room stays", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann],
        group,
        rooms: [one, two],
      } = yield* groupWith(["ann"], ["one", "two"])
      const results = yield* Effect.all(
        [Effect.result(groups.deleteRoom(ann!.id, one!.id)), Effect.result(groups.deleteRoom(ann!.id, two!.id))],
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
      expect((yield* groups.get(ann!.id, group.id)).rooms).toHaveLength(1)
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

  it.effect("people who wrote and then left keep their name in the room's former members", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const conversations = yield* ConversationService
      const {
        people: [ann, ben, cy],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cy"])
      yield* send(ben!.id, room!.conversationId, "hi from ben")
      yield* groups.leave(ben!.id, group.id)
      yield* groups.removeMember(ann!.id, group.id, cy!.id as never)
      const { members } = yield* conversations.get(ann!.id, room!.conversationId)
      expect(members.people.map((p) => p.person.id)).toEqual([ann!.id])
      // Cy never wrote, but the notice of their removal names them (newest first).
      expect(members.former.map((p) => p.person.displayName)).toEqual([cy!.displayName, ben!.displayName])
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
            [groups.join(joiner.id, invite.code), groups.createRoom(ann!.id, group.id, `race-${i}`, null, null, null)],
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
        Array.from({ length: 8 }, () => Effect.exit(groups.createRoom(owner.id, group.id, "dup", null, null, null))),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
      const failures = results.flatMap((r) => (r._tag === "Failure" ? [String(r.cause)] : []))
      expect(failures).toHaveLength(7)
      expect(failures.every((f) => f.includes("Conflict"))).toBe(true)
      expect(yield* sql`SELECT 1 FROM rooms WHERE group_id = ${group.id} AND name = 'dup'`).toHaveLength(1)
      // Different names made at once get different positions.
      yield* Effect.all(
        Array.from({ length: 6 }, (_, i) => groups.createRoom(owner.id, group.id, `r${i}`, null, null, null)),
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
        [a!, b!].map((r) => Effect.exit(groups.updateRoom(owner.id, r.id, "same", null, null))),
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
          [groups.leave(ben!.id, group.id), groups.createRoom(ann!.id, group.id, "newroom", null, null, null)],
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

  it.effect("a Group made with people has them in its first room; ids that don't exist or repeat are handled", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const [ann, ben, cy] = yield* Effect.all([person("ann"), person("ben"), person("cy")])
      const seen = yield* listen(ben.id)
      // The creator and repeats are ignored.
      const { group, room } = yield* groups.create(ann.id, "Trio", "general", [ben.id, cy.id, ben.id, ann.id])
      const view = yield* groups.get(ben.id, group.id)
      expect(view.members.map((m) => [m.memberId, m.role]).sort()).toEqual(
        [
          [ann.id, "owner"],
          [ben.id, "member"],
          [cy.id, "member"],
        ].sort(),
      )
      expect(yield* send(cy.id, room.conversationId, "hi")).toMatchObject({ seq: 1 })
      yield* flush
      expect(seen.some((e) => e._tag === "HomeRowUpserted" && e.row.type === "group")).toBe(true)
      // Deny: someone who doesn't exist.
      expect((yield* Effect.flip(groups.create(ann.id, "Ghosts", "general", [ben.id, "p_nobody" as never])))._tag).toBe(
        "NotFound",
      )
      expect(yield* sql`SELECT 1 FROM groups WHERE name = 'Ghosts'`).toHaveLength(0)
      // Deny: 50 other people.
      const crowd = yield* Effect.forEach(
        Array.from({ length: 50 }, (_, i) => `x${i}`),
        person,
      )
      expect(
        (yield* Effect.flip(
          groups.create(
            ann.id,
            "Crowd",
            "general",
            crowd.map((p) => p.id),
          ),
        ))._tag,
      ).toBe("Invalid")
      const ok = yield* groups.create(
        ann.id,
        "Crowd",
        "general",
        crowd.slice(0, 49).map((p) => p.id),
      )
      expect((yield* groups.get(ann.id, ok.group.id)).members).toHaveLength(50)
    }),
  )

  it.effect("update: the owner and admins rename and members hear of it; others can't", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben, cy],
        group,
      } = yield* groupWith(["ann", "ben", "cy"])
      const eve = yield* person("eve")
      yield* makeAdmin(group.id, ben!.id)
      const seen = yield* listen(cy!.id)
      expect(yield* groups.update(ben!.id, group.id, "Crew")).toMatchObject({ id: group.id, name: "Crew" })
      expect((yield* groups.update(ann!.id, group.id, "Crew 2")).name).toBe("Crew 2")
      yield* flush
      expect(
        seen.filter((e) => e._tag === "GroupChanged").map((e) => e._tag === "GroupChanged" && e.group.name),
      ).toEqual(["Crew", "Crew 2"])
      expect(
        seen.flatMap((e) => (e._tag === "HomeRowUpserted" && e.row.type === "group" ? [e.row.group.name] : [])),
      ).toEqual(["Crew", "Crew 2"])
      // Deny: a plain member, a stranger, a Group that isn't there.
      expect((yield* Effect.flip(groups.update(cy!.id, group.id, "Mine")))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(groups.update(eve.id, group.id, "Mine")))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(groups.update(ann!.id, "g_nope" as never, "Mine")))._tag).toBe("NotFound")
      expect((yield* groups.get(ann!.id, group.id)).group.name).toBe("Crew 2")
    }),
  )

  const photo = (head: ReadonlyArray<number>, contentType: GroupPhoto["contentType"], size = 64): GroupPhoto => ({
    contentType,
    data: Buffer.from([...head, ...Array.from({ length: Math.max(0, size - head.length) }, () => 7)]).toString(
      "base64",
    ),
  })
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  const JPEG = [0xff, 0xd8, 0xff, 0xe0]
  const WEBP = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]

  it.effect("photo: an admin sets it, members read exactly those bytes, removing it clears it", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      expect(group.photoUpdatedAt).toBeNull()
      expect((yield* Effect.flip(groups.photo(ben!.id, group.id)))._tag).toBe("NotFound")
      const seen = yield* listen(ben!.id)
      const png = photo(PNG, "image/png")
      const set = yield* groups.setPhoto(ann!.id, group.id, png)
      expect(set.photoUpdatedAt).not.toBeNull()
      expect(yield* groups.photo(ben!.id, group.id)).toEqual(png)
      yield* flush
      expect(seen.some((e) => e._tag === "GroupChanged" && e.group.photoUpdatedAt === set.photoUpdatedAt)).toBe(true)
      expect(
        seen.some((e) => e._tag === "HomeRowUpserted" && e.row.type === "group" && e.row.group.photoUpdatedAt !== null),
      ).toBe(true)
      // JPEG and WebP are accepted too, and replace the old one.
      for (const p of [photo(JPEG, "image/jpeg"), photo(WEBP, "image/webp")]) {
        yield* groups.setPhoto(ann!.id, group.id, p)
        expect(yield* groups.photo(ann!.id, group.id)).toEqual(p)
      }
      const cleared = yield* groups.setPhoto(ann!.id, group.id, null)
      expect(cleared.photoUpdatedAt).toBeNull()
      expect((yield* Effect.flip(groups.photo(ben!.id, group.id)))._tag).toBe("NotFound")
    }),
  )

  it.effect("photo deny: strangers can't read, members can't write, wrong or oversized data is refused", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const eve = yield* person("eve")
      yield* groups.setPhoto(ann!.id, group.id, photo(PNG, "image/png"))
      expect((yield* Effect.flip(groups.photo(eve.id, group.id)))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(groups.setPhoto(ben!.id, group.id, photo(PNG, "image/png"))))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(groups.setPhoto(eve.id, group.id, null)))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(groups.setPhoto(ann!.id, "g_nope" as never, null)))._tag).toBe("NotFound")
      // The bytes must be what the contentType says (magic bytes), and be an image at all.
      for (const bad of [
        photo(JPEG, "image/png"),
        photo(PNG, "image/webp"),
        photo([0x47, 0x49, 0x46, 0x38], "image/png"), // GIF
        photo([0x3c, 0x73, 0x76, 0x67], "image/jpeg"), // "<svg"
        { contentType: "image/png", data: "AAAA" } as GroupPhoto,
        { contentType: "image/png", data: "" } as GroupPhoto,
      ])
        expect(yield* Effect.flip(groups.setPhoto(ann!.id, group.id, bad))).toMatchObject({ _tag: "Invalid" })
      expect(
        yield* Effect.flip(groups.setPhoto(ann!.id, group.id, photo(PNG, "image/png", MAX_PHOTO_BYTES + 1))),
      ).toMatchObject({
        _tag: "Invalid",
      })
      // The limit itself is fine, and nothing above touched the stored photo.
      yield* groups.setPhoto(ann!.id, group.id, photo(PNG, "image/png", MAX_PHOTO_BYTES))
      expect((yield* groups.photo(ben!.id, group.id)).contentType).toBe("image/png")
    }),
  )
})
