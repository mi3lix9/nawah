import type { HomeRow } from "@nawah/contracts"
import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { groupWith, person, send, TestApp } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { ConversationService } from "./ConversationService.ts"

const groupRow = (rows: ReadonlyArray<HomeRow>) =>
  rows.find((r): r is Extract<HomeRow, { type: "group" }> => r.type === "group")!

it.layer(TestApp, { timeout: 120_000 })("ConversationService", (it) => {
  it.effect("a Group's badge counts unread rooms, not messages", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const {
        people: [ann, ben],
        rooms: [a, b, c],
      } = yield* groupWith(["ann", "ben"], ["a", "b", "c"])
      expect(groupRow(yield* conversations.home(ben!.id)).unreadRooms).toBe(0)

      // Three messages in room a and one in room b: two unread rooms.
      yield* send(ann!.id, a!.conversationId, "1")
      yield* send(ann!.id, a!.conversationId, "2")
      yield* send(ann!.id, a!.conversationId, "3")
      yield* send(ann!.id, b!.conversationId, "4")
      expect(groupRow(yield* conversations.home(ben!.id)).unreadRooms).toBe(2)
      // Your own messages don't make a room unread for you.
      expect(groupRow(yield* conversations.home(ann!.id)).unreadRooms).toBe(0)

      yield* conversations.markRead(ben!.id, a!.conversationId, 3)
      expect(groupRow(yield* conversations.home(ben!.id)).unreadRooms).toBe(1)
      yield* conversations.markRead(ben!.id, b!.conversationId, 99) // beyond the end: clamped
      expect(groupRow(yield* conversations.home(ben!.id)).unreadRooms).toBe(0)
      void c
    }),
  )

  it.effect("a thread-only reply doesn't make the room unread; Also send to room does", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const root = yield* send(ann!.id, room!.conversationId, "root")
      yield* conversations.markRead(ben!.id, room!.conversationId, root.seq)
      yield* send(ann!.id, room!.conversationId, "side talk", { threadRootId: root.id })
      expect(groupRow(yield* conversations.home(ben!.id)).unreadRooms).toBe(0)
      yield* send(ann!.id, room!.conversationId, "everyone look", { threadRootId: root.id, alsoSentToRoom: true })
      expect(groupRow(yield* conversations.home(ben!.id)).unreadRooms).toBe(1)
    }),
  )

  it.effect("the @ marker shows while a mention is unread", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const groups = yield* GroupService
      const {
        people: [ann, ben],
        group,
        rooms: [a, b],
      } = yield* groupWith(["ann", "ben"], ["a", "b"])
      yield* send(ann!.id, a!.conversationId, `hey @${ben!.handle}`)
      yield* send(ann!.id, b!.conversationId, "no mention")
      expect(groupRow(yield* conversations.home(ben!.id))).toMatchObject({ unreadRooms: 2, mentioned: true })
      const rooms = (yield* groups.get(ben!.id, group.id)).rooms
      expect(rooms.map((r) => [r.room.name, r.unread, r.mentioned])).toEqual([
        ["a", true, true],
        ["b", true, false],
      ])
      yield* conversations.markRead(ben!.id, a!.conversationId, 1)
      expect(groupRow(yield* conversations.home(ben!.id))).toMatchObject({ unreadRooms: 1, mentioned: false })
    }),
  )

  it.effect("a reply quoting my message shows the @ marker too", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const {
        people: [ann, ben],
        rooms: [a],
      } = yield* groupWith(["ann", "ben"])
      const mine = yield* send(ben!.id, a!.conversationId, "mine")
      yield* send(ann!.id, a!.conversationId, "not a reply")
      expect(groupRow(yield* conversations.home(ben!.id)).mentioned).toBe(false)
      const reply = yield* send(ann!.id, a!.conversationId, "answer", { replyToId: mine.id })
      expect(groupRow(yield* conversations.home(ben!.id)).mentioned).toBe(true)
      // The author of the reply is not marked.
      expect(groupRow(yield* conversations.home(ann!.id)).mentioned).toBe(false)
      yield* conversations.markRead(ben!.id, a!.conversationId, reply.seq)
      expect(groupRow(yield* conversations.home(ben!.id)).mentioned).toBe(false)
    }),
  )

  it.effect("a one-room Group opens straight into its room", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const groups = yield* GroupService
      const {
        owner,
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      expect(groupRow(yield* conversations.home(owner.id)).singleRoomConversationId).toBe(room!.conversationId)
      yield* groups.createRoom(owner.id, group.id, "second", null, null, null)
      expect(groupRow(yield* conversations.home(owner.id)).singleRoomConversationId).toBeNull()
    }),
  )

  it.effect("chats.open reuses the chat, from either side", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const [ann, ben, cy] = yield* Effect.all([person("ann"), person("ben"), person("cy")])
      const one = yield* conversations.openChat(ann.id, ben.id)
      const two = yield* conversations.openChat(ben.id, ann.id)
      const three = yield* conversations.openChat(ann.id, ben.id)
      expect(one.kind).toBe("chat")
      expect([two.id, three.id]).toEqual([one.id, one.id])
      expect((yield* conversations.openChat(ann.id, cy.id)).id).not.toBe(one.id)
      expect((yield* Effect.flip(conversations.openChat(ann.id, ann.id)))._tag).toBe("Invalid")
      expect((yield* Effect.flip(conversations.openChat(ann.id, "p_missing" as never)))._tag).toBe("NotFound")
    }),
  )

  it.effect("chats show the other person and unread conversations, not messages", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const chat = yield* conversations.openInvitedChat(ann.id, ben.id)
      for (let i = 0; i < 5; i++) yield* send(ann.id, chat.id, `m${i}`)
      const row = (yield* conversations.home(ben.id)).find((r) => r.type === "conversation")!
      expect(row).toMatchObject({ unread: true, mentioned: false, lastMessage: { body: "m4" } })
      expect(row.type === "conversation" && row.members.people.map((p) => p.person.id)).toEqual([ann.id])
      const mine = (yield* conversations.home(ann.id)).find((r) => r.type === "conversation")!
      expect(mine).toMatchObject({ unread: false })
    }),
  )

  it.effect("a deleted last message gives way to the one before it on Home", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const messages = yield* MessageService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const chat = yield* conversations.openInvitedChat(ann.id, ben.id)
      yield* send(ann.id, chat.id, "see you")
      const oops = yield* send(ann.id, chat.id, "oops")
      yield* messages.delete(ann.id, oops.id)
      const row = (yield* conversations.home(ben.id)).find((r) => r.type === "conversation")!
      expect(row).toMatchObject({ lastMessage: { body: "see you" } })
    }),
  )

  it.effect("a Group made with people is one home row for each of them, opening straight into its room", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const groups = yield* GroupService
      const [ann, ben, cy, dee] = yield* Effect.all([person("ann"), person("ben"), person("cy"), person("dee")])
      const { room } = yield* groups.create(ann.id, "Trio", "general", [ben.id, cy.id])
      for (const p of [ann, ben, cy]) {
        const rows = (yield* conversations.home(p.id)).filter((r) => r.type === "group")
        expect(rows).toHaveLength(1)
        expect(groupRow(rows)).toMatchObject({ group: { name: "Trio" }, singleRoomConversationId: room.conversationId })
      }
      expect(yield* conversations.home(dee.id)).toEqual([])
      expect((yield* Effect.flip(conversations.get(dee.id, room.conversationId)))._tag).toBe("Forbidden")
      expect((yield* conversations.get(ben.id, room.conversationId)).members.people).toHaveLength(3)
    }),
  )

  it.effect("deny: a non-member can't read or mark a conversation read", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const {
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const eve = yield* person("eve")
      expect((yield* Effect.flip(conversations.get(eve.id, room!.conversationId)))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(conversations.markRead(eve.id, room!.conversationId, 1)))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(conversations.get(eve.id, "c_missing" as never)))._tag).toBe("NotFound")
    }),
  )
})
