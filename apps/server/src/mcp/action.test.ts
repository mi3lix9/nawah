import { it } from "@effect/vitest"
import type { ApprovalAction, RoomId } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { scopeWorld, type ScopeWorld } from "../../test/desk.ts"
import { person, send, TestApp } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { ApprovalService } from "../bots/ApprovalService.ts"
import { Bot } from "../bots/Bot.ts"
import { cardFor } from "./cards.ts"

/** What the card of this call says, on a turn the owner asked for in the Group's room. */
const asked = (w: ScopeWorld) =>
  Effect.gen(function* () {
    const turn = yield* w.started(send(w.owner.id, w.cid, `@${w.a.handle} go`))
    const card = (name: string, input: unknown) =>
      Effect.map(cardFor(w.connectorId, w.a.id, turn.turnId, { name, input }), (c) => {
        expect(c, name).toMatchObject({ tool: name, input })
        return (c as ApprovalAction).names
      })
    return { turn, card }
  })

it.layer(TestApp, { timeout: 120_000 })("what an Approval of our own tool says", (it) => {
  it.effect("names every id for the owner: places, messages, people, roles, sections, tags, options", () =>
    Effect.gen(function* () {
      const w = yield* scopeWorld
      const { card } = yield* asked(w)
      const groups = yield* GroupService
      const said = yield* send(w.ben.id, w.cid, "Lunch at 12?")
      const room = { kind: "room", name: "general", inside: "Team" }
      expect(
        yield* card("messages_send", { conversationId: w.cid, body: "Yes", threadRootId: said.id, replyToId: said.id }),
      ).toEqual({
        [w.cid]: room,
        [said.id]: { kind: "message", name: "ben", text: "Lunch at 12?" },
        [`@in:${said.id}`]: room,
      })
      const section = yield* groups.createSection(w.owner.id, w.group.id, "Work")
      const [role] = yield* w.sql<{ id: string }>`
        INSERT INTO group_roles (id, group_id, name, position, permissions, created_at)
        VALUES ('r_ops', ${w.group.id}, 'Ops', 5, 1, 1) RETURNING id`
      expect(yield* card("roles_assign", { groupId: w.group.id, memberId: w.ben.id, roleId: role!.id })).toEqual({
        [w.group.id]: { kind: "group", name: "Team" },
        [w.ben.id]: { kind: "person", name: "ben", inside: `@${w.ben.handle}` },
        r_ops: { kind: "role", name: "Ops", inside: "Team", permissions: [expect.any(String)] },
      })
      expect(
        yield* card("groups_createRoom", {
          groupId: w.group.id,
          name: "secret",
          sectionId: section.id,
          topic: null,
          private: { roleIds: ["r_ops"], memberIds: [w.ben.id] },
        }),
      ).toMatchObject({ [section.id]: { name: "Work" }, r_ops: { name: "Ops" }, [w.ben.id]: { name: "ben" } })
      expect(yield* card("groups_updateRoom", { roomId: w.room.id, name: "chat", topic: null })).toEqual({
        [w.room.id]: room,
      })

      // Options, items and tags are the message's and the room's own.
      yield* w.sql`UPDATE messages SET content = ${JSON.stringify({
        _tag: "poll",
        poll: {
          question: "Where?",
          options: [
            { id: "o1", text: "Here" },
            { id: "o2", text: "There" },
          ],
          multiple: false,
          anonymous: false,
        },
      })}::jsonb WHERE id = ${said.id}`
      expect(yield* card("polls_vote", { messageId: said.id, optionIds: ["o2", "o9"] })).toMatchObject({
        o2: { kind: "option", name: "There" },
        o9: null,
      })
      yield* w.sql`UPDATE rooms SET tags = '[{"id":"t1","name":"bug"}]'::jsonb WHERE id = ${w.room.id as RoomId}`
      expect(yield* card("threads_setTags", { rootMessageId: said.id, tagIds: ["t1"] })).toMatchObject({
        t1: { kind: "tag", name: "bug" },
      })
    }),
  )

  it.effect("what the owner can't see, or isn't there, has no name", () =>
    Effect.gen(function* () {
      const w = yield* scopeWorld
      const { card } = yield* asked(w)
      const groups = yield* GroupService
      const zed = yield* person("zed")
      const { group, room } = yield* groups.create(zed.id, "Zed's", "plans", [])
      const secret = yield* send(zed.id, room.conversationId, "Our secret")
      // The Bot may even be there: the card is the owner's.
      yield* w.sql`INSERT INTO participants (conversation_id, member_id) VALUES (${room.conversationId}, ${w.a.id})`
      for (const [tool, input] of [
        ["messages_send", { conversationId: room.conversationId, body: "x", threadRootId: secret.id }],
        ["messages_delete", { messageId: secret.id }],
        ["groups_removeMember", { groupId: group.id, memberId: zed.id }],
        ["groups_updateRoom", { roomId: room.id, name: "x", topic: null }],
        ["messages_delete", { messageId: "m_nothing" }],
      ] as const) {
        const names = yield* card(tool, input)
        expect(
          Object.values(names).every((n) => n === null),
          tool,
        ).toBe(true)
        expect(JSON.stringify(names)).not.toMatch(/secret|plans|Zed/)
        expect(Object.keys(names).length).toBeGreaterThan(0)
      }
      // A private room of the owner's own Group that they aren't in, too.
      yield* w.sql`DELETE FROM participants WHERE conversation_id = ${w.cid} AND member_id = ${w.owner.id}`
      expect(yield* card("messages_send", { conversationId: w.cid, body: "x" })).toEqual({ [w.cid]: null })
    }),
  )

  it.effect("what a tool takes from its turn is said too", () =>
    Effect.gen(function* () {
      const w = yield* scopeWorld
      const { card } = yield* asked(w)
      expect(yield* card("notes_write", { notes: "plum" })).toMatchObject({ "@notes": { kind: "group", name: "Team" } })
      expect(
        yield* card("automations_create", { name: "Daily", prompt: "Hi", when: { _tag: "interval", minutes: 60 } }),
      ).toEqual({
        "@place": { kind: "room", name: "general", inside: "Team" },
        "@target": { kind: "bot-chat", name: "" },
        "@zone": { kind: "zone", name: "UTC" },
      })
    }),
  )

  it.effect("arguments that aren't what the tool takes are shown as they are", () =>
    Effect.gen(function* () {
      const w = yield* scopeWorld
      const { card } = yield* asked(w)
      for (const input of [null, "x", [1], { conversationId: 5 }, { messageId: { id: "x" } }])
        yield* card("messages_send", input)
      expect(yield* card("messages_teleport", { to: "moon" })).toEqual({})
    }),
  )

  it.effect("it is kept with the Approval word for word, and only its owner reads it", () =>
    Effect.gen(function* () {
      const w = yield* scopeWorld
      const { turn } = yield* asked(w)
      const action = { tool: "notes_write", input: { notes: "a\u0000b\u202e" }, names: {} }
      yield* (yield* Bot.client)(w.a.id).TurnEvent({
        event: {
          _tag: "ApprovalRequested",
          turnId: turn.turnId,
          requestId: "r1" as never,
          tool: "command",
          summary: "Nawah: notes_write",
          detail: null,
        },
        action,
      })
      const approvals = yield* ApprovalService
      const [mine] = yield* approvals.pending(w.owner.id)
      expect(mine).toMatchObject({ action, groupId: w.group.id })
      expect((yield* Effect.flip(approvals.get(w.ben.id, mine!.id)))._tag).toBe("Forbidden")
    }),
  )
})
