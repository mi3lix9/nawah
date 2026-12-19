import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { expect } from "vitest"
import { GROUP_EVENT_REF, GroupEvent, type ConversationId, type PersonId } from "@nawah/contracts"
import { groupWith, makeAdmin, person, send, TestApp } from "../../test/support.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { BanService } from "./BanService.ts"
import { GroupNotices } from "./GroupNotices.ts"
import { GroupService } from "./GroupService.ts"

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(GroupEvent))

/** The notices `viewer` reads in a room, oldest first. */
const notices = (viewer: PersonId, conversationId: ConversationId) =>
  Effect.gen(function* () {
    const list = yield* (yield* MessageService).list(viewer, conversationId, null, 50)
    return list
      .filter((m) => m.kind === "system" && m.ref === GROUP_EVENT_REF)
      .sort((a, b) => a.seq - b.seq)
      .map((m) => decode(m.body))
  })

it.layer(TestApp, { timeout: 120_000 })("GroupNotices", (it) => {
  it.effect("joins, leaves and Group changes show in the first room, and are never unread", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann],
        group,
        rooms: [general, other],
      } = yield* groupWith(["ann"], ["general", "other"])
      const ben = yield* person("ben")
      const invite = yield* groups.createInvite(ann!.id, group.id, 60_000, null)
      yield* groups.join(ben.id, invite.code)
      yield* groups.update(ann!.id, group.id, "Renamed")
      yield* groups.leave(ben.id, group.id)
      expect(yield* notices(ann!.id, general!.conversationId)).toEqual([
        { type: "joined", member: ben.id },
        { type: "renamed", actor: ann!.id, name: "Renamed" },
        { type: "left", member: ben.id },
      ])
      expect(yield* notices(ann!.id, other!.conversationId)).toEqual([])
      const rows = yield* (yield* ConversationService).home(ann!.id)
      const row = rows.find((r) => r.type === "group")
      expect(row).toMatchObject({ unreadRooms: 0 })
    }),
  )

  it.effect("join notices go to the room picked, or nowhere", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const settings = yield* GroupNotices
      const {
        people: [ann],
        group,
        rooms: [general, welcome],
      } = yield* groupWith(["ann"], ["general", "welcome"])
      expect(yield* settings.settings(ann!.id, group.id)).toEqual({
        joinRoomId: general!.id,
        showRemover: "admins",
      })
      yield* settings.set(ann!.id, group.id, welcome!.id, "admins")
      const invite = yield* groups.createInvite(ann!.id, group.id, 60_000, null)
      const ben = yield* person("ben")
      yield* groups.join(ben.id, invite.code)
      expect(yield* notices(ann!.id, welcome!.conversationId)).toEqual([{ type: "joined", member: ben.id }])
      expect(yield* notices(ann!.id, general!.conversationId)).toEqual([])

      yield* settings.set(ann!.id, group.id, null, "admins")
      const cy = yield* person("cy")
      yield* groups.join(cy.id, invite.code)
      expect(yield* notices(ann!.id, welcome!.conversationId)).toHaveLength(1)
      expect(yield* notices(ann!.id, general!.conversationId)).toEqual([])

      // Members can't change it.
      expect((yield* Effect.flip(settings.set(ben.id, group.id, null, "everyone")))._tag).toBe("Forbidden")
    }),
  )

  it.effect("who removed someone: admins only by default; everyone, or no one", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const bans = yield* BanService
      const settings = yield* GroupNotices
      const {
        people: [ann, ben, cy, dee],
        group,
        rooms: [general],
      } = yield* groupWith(["ann", "ben", "cy", "dee"])
      yield* makeAdmin(group.id, ben!.id)
      yield* settings.set(ann!.id, group.id, null, "admins")
      yield* groups.removeMember(ann!.id, group.id, dee!.id as never)
      const full = { type: "removed", member: dee!.id, banned: false, actor: ann!.id }
      const bare = { type: "removed", member: dee!.id, banned: false }
      const removals = (viewer: PersonId) =>
        Effect.map(notices(viewer, general!.conversationId), (all) => all.filter((e) => e.type === "removed"))
      expect(yield* removals(ann!.id)).toEqual([full])
      expect(yield* removals(ben!.id)).toEqual([full])
      expect(yield* removals(cy!.id)).toEqual([bare])

      yield* settings.set(ann!.id, group.id, null, "none")
      yield* bans.ban(ann!.id, group.id, ben!.id as never, null)
      expect((yield* notices(ann!.id, general!.conversationId)).at(-1)).toEqual({
        type: "removed",
        member: ben!.id,
        banned: true,
      })
    }),
  )

  it.effect("a notice can't be replied to, reacted to, edited or start a thread", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        group,
        rooms: [general],
      } = yield* groupWith(["ann", "ben"])
      yield* groups.update(ann!.id, group.id, "New name")
      const [notice] = (yield* messages.list(ann!.id, general!.conversationId, null, 10)).filter(
        (m) => m.kind === "system",
      )
      expect((yield* Effect.flip(send(ben!.id, general!.conversationId, "hi", { replyToId: notice!.id })))._tag).toBe(
        "Invalid",
      )
      expect(
        (yield* Effect.flip(send(ben!.id, general!.conversationId, "hi", { threadRootId: notice!.id })))._tag,
      ).toBe("Invalid")
      expect((yield* Effect.flip(messages.react(ben!.id, notice!.id, "👍", true)))._tag).toBe("Invalid")
      // Ann renamed the Group, so she is the notice's author.
      expect((yield* Effect.flip(messages.edit(ann!.id, notice!.id, "changed")))._tag).toBe("Invalid")
    }),
  )
})
