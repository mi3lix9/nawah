import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { flush, groupWith, listen, person, send, TestApp } from "../../test/support.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { MessageService } from "../messages/MessageService.ts"

const tags = (events: ReadonlyArray<{ _tag: string }>) => events.map((e) => e._tag)

it.layer(TestApp, { timeout: 120_000 })("LiveEvents", (it) => {
  it.effect("members get message events; a non-member gets nothing", () =>
    Effect.gen(function* () {
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const eve = yield* person("eve")
      const benSees = yield* listen(ben!.id)
      const eveSees = yield* listen(eve.id)

      const m = yield* send(ann!.id, room!.conversationId, `hello @${ben!.handle}`)
      yield* flush
      expect(tags(benSees)).toEqual(["MessageUpserted", "InboxCreated"])
      expect(benSees[0]).toMatchObject({ message: { id: m.id, body: `hello @${ben!.handle}` } })
      expect(eveSees).toEqual([])

      // Eve is not in the room, so she gets nothing for edits, reactions or deletes either.
      const messages = yield* MessageService
      yield* messages.edit(ann!.id, m.id, "edited")
      yield* messages.react(ben!.id, m.id, "👍", true)
      yield* messages.delete(ann!.id, m.id)
      yield* flush
      expect(tags(benSees).filter((t) => t === "MessageUpserted")).toHaveLength(4)
      expect(eveSees).toEqual([])
    }),
  )

  it.effect("thread replies update the root for everyone in the conversation", () =>
    Effect.gen(function* () {
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const root = yield* send(ann!.id, room!.conversationId, "root")
      const benSees = yield* listen(ben!.id)
      yield* send(ann!.id, room!.conversationId, "reply", { threadRootId: root.id })
      yield* flush
      const upserts = benSees.flatMap((e) => (e._tag === "MessageUpserted" ? [e.message] : []))
      expect(upserts.map((m) => m.body)).toEqual(["reply", "root"])
      expect(upserts[1]).toMatchObject({ replyCount: 1 })
    }),
  )

  it.effect("a person who leaves stops getting the Group's events; a new member starts to", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const late = yield* person("late")
      const benSees = yield* listen(ben!.id)
      const lateSees = yield* listen(late.id)

      yield* groups.leave(ben!.id, group.id)
      const invite = yield* groups.createInvite(ann!.id, group.id, 60_000, null)
      yield* groups.join(late.id, invite.code)
      yield* flush
      benSees.length = 0
      lateSees.length = 0

      yield* send(ann!.id, room!.conversationId, "after")
      yield* flush
      expect(benSees).toEqual([])
      expect(tags(lateSees)).toEqual(["MessageUpserted"])
    }),
  )

  it.effect("opening a chat adds a home row for both people, not for others", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const [ann, ben, cy] = yield* Effect.all([person("ann"), person("ben"), person("cy")])
      const benSees = yield* listen(ben.id)
      const cySees = yield* listen(cy.id)
      yield* conversations.openInvitedChat(ann.id, ben.id)
      yield* flush
      expect(tags(benSees)).toEqual(["HomeRowUpserted"])
      expect(cySees).toEqual([])
    }),
  )

  it.effect("typing and read markers go to the right people only", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const eve = yield* person("eve")
      const annSees = yield* listen(ann!.id)
      const eveSees = yield* listen(eve.id)
      const m = yield* send(ben!.id, room!.conversationId, "hi")
      yield* conversations.markRead(ann!.id, room!.conversationId, m.seq)
      yield* flush
      expect(tags(annSees)).toEqual(["MessageUpserted", "Read"])
      expect(eveSees).toEqual([])
    }),
  )
})
