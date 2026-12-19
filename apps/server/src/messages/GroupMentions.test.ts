import { it } from "@effect/vitest"
import type { PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { groupWith, send, TestApp } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { asMember } from "../util.ts"
import { RoleService } from "../groups/RoleService.ts"
import { InboxService } from "../inbox/InboxService.ts"

const kinds = (items: ReadonlyArray<{ kind: string }>) => items.map((i) => i.kind)

it.layer(TestApp, { timeout: 120_000 })("@everyone, @room and role mentions", (it) => {
  it.effect("@everyone and @room need MentionEveryone; without it the text stays plain", () =>
    Effect.gen(function* () {
      const inbox = yield* InboxService
      const roles = yield* RoleService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben, cat],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cat"])
      const items = (p: PersonId) => inbox.list(p, null, 20)

      // ben may not
      const plain = yield* send(ben!.id, room!.conversationId, "hello @everyone and @room")
      expect(plain.mentions).toEqual([])
      expect(yield* items(ann!.id)).toEqual([])
      expect(yield* items(cat!.id)).toEqual([])

      // the owner may: everyone but the author is told; the "@" marker moves too
      yield* send(ann!.id, room!.conversationId, "meeting at 5, @everyone")
      expect(kinds(yield* items(ben!.id))).toEqual(["mention"])
      expect(kinds(yield* items(cat!.id))).toEqual(["mention"])
      expect(yield* items(ann!.id)).toEqual([])
      const [mark] = yield* sql<{ mention: boolean }>`
        SELECT (last_mention_seq > last_read_seq) AS mention FROM participants WHERE conversation_id = ${room!.conversationId} AND member_id = ${cat!.id}`
      expect(mark!.mention).toBe(true)

      // @room: only those online (cat is, ben isn't)
      yield* sql`UPDATE person_status SET presence = 'online' WHERE person_id = ${cat!.id}`
      yield* sql`UPDATE person_status SET presence = 'offline' WHERE person_id = ${ben!.id}`
      yield* sql`DELETE FROM inbox_items`
      yield* send(ann!.id, room!.conversationId, "@room anyone around?")
      expect(yield* items(ben!.id)).toEqual([])
      expect(kinds(yield* items(cat!.id))).toEqual(["mention"])

      // granting the flag to a role makes it work for ben
      const mods = yield* roles.create(ann!.id, group.id, {
        name: "Mods",
        color: null,
        permissions: ["MentionEveryone"],
        mentionable: false,
        hoist: false,
      })
      yield* roles.assign(ann!.id, group.id, ben!.id, mods.id, true)
      yield* sql`DELETE FROM inbox_items`
      yield* send(ben!.id, room!.conversationId, "now @everyone")
      expect(kinds(yield* items(cat!.id))).toEqual(["mention"])
      expect(kinds(yield* items(ann!.id))).toEqual(["mention"])
    }),
  )

  it.effect(
    "@<role name> notifies the role's members who are in the room: needs a mentionable role, or MentionEveryone",
    () =>
      Effect.gen(function* () {
        const inbox = yield* InboxService
        const roles = yield* RoleService
        const groups = yield* GroupService
        const {
          people: [ann, ben, cat, dan],
          group,
          rooms: [room],
        } = yield* groupWith(["ann", "ben", "cat", "dan"])
        const crew = yield* roles.create(ann!.id, group.id, {
          name: "Night Crew",
          color: null,
          permissions: [],
          mentionable: false,
          hoist: false,
        })
        yield* roles.assign(ann!.id, group.id, cat!.id, crew.id, true)
        yield* roles.assign(ann!.id, group.id, dan!.id, crew.id, true)
        // not mentionable, sender lacks MentionEveryone: plain text
        yield* send(ben!.id, room!.conversationId, "ping @Night Crew")
        expect(yield* inbox.list(cat!.id, null, 20)).toEqual([])
        // the owner may anyway
        yield* send(ann!.id, room!.conversationId, "ping @night crew please")
        expect(kinds(yield* inbox.list(cat!.id, null, 20))).toEqual(["mention"])
        expect(kinds(yield* inbox.list(dan!.id, null, 20))).toEqual(["mention"])
        expect(yield* inbox.list(ben!.id, null, 20)).toEqual([])
        // mentionable: anyone may; a longer word after the name is not the name
        yield* roles.update(ann!.id, crew.id, { mentionable: true })
        yield* send(ben!.id, room!.conversationId, "@Night Crewmates no")
        expect(yield* inbox.list(cat!.id, null, 20)).toHaveLength(1)
        yield* send(ben!.id, room!.conversationId, "(@Night Crew) yes")
        expect(yield* inbox.list(cat!.id, null, 20)).toHaveLength(2)
        expect(yield* inbox.list(ben!.id, null, 20)).toEqual([])

        // a private room tells only the role's members who are in it
        const secret = yield* groups.createRoom(ann!.id, group.id, "secret", null, null, null, {
          roleIds: [],
          memberIds: [asMember(cat!.id)],
        })
        yield* send(ann!.id, secret.conversationId, "@Night Crew psst")
        expect(yield* inbox.list(cat!.id, null, 20)).toHaveLength(3)
        expect(yield* inbox.list(dan!.id, null, 20)).toHaveLength(2)
        // and an @everyone there reaches only its viewers
        yield* send(ann!.id, secret.conversationId, "@everyone psst")
        expect(yield* inbox.list(dan!.id, null, 20)).toHaveLength(2)
        expect(yield* inbox.list(ben!.id, null, 20)).toEqual([])
      }),
  )

  it.effect("group mentions never reach a Bot or start a turn: they are not in the message's mentions", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann],
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      yield* sql`INSERT INTO accounts (id, kind, handle, display_name, avatar_color) VALUES ('b_gm_bot', 'bot', 'gmbot', 'Bot', '#000')`
      yield* sql`INSERT INTO group_members (group_id, member_id, role, joined_at) VALUES (${group.id}, 'b_gm_bot', 'member', 0)`
      yield* sql`INSERT INTO participants (conversation_id, member_id, last_read_seq) VALUES (${room!.conversationId}, 'b_gm_bot', 0)`
      const m = yield* send(ann!.id, room!.conversationId, "@everyone @room")
      expect(m.mentions).toEqual([])
      expect(yield* sql`SELECT 1 FROM inbox_items WHERE person_id = 'b_gm_bot'`).toHaveLength(0)
    }),
  )
})
