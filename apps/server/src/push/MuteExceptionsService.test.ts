import { it } from "@effect/vitest"
import type { ChatRef, ConversationId, GroupId } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { groupWith, person, TestApp } from "../../test/support.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { MuteExceptionsService } from "./MuteExceptionsService.ts"

const group = (id: GroupId): ChatRef => ({ _tag: "Group", id })
const conversation = (id: ConversationId): ChatRef => ({ _tag: "Conversation", id })

it.layer(TestApp, { timeout: 120_000 })("MuteExceptionsService", (it) => {
  it.effect("mentions pass a muted Group until I say otherwise, and not a muted Chat", () =>
    Effect.gen(function* () {
      const service = yield* MuteExceptionsService
      const { people, group: g } = yield* groupWith(["ann", "ben"])
      const [ann, ben] = people as [(typeof people)[0], (typeof people)[0]]
      const chat = yield* (yield* ConversationService).openChat(ann.id, ben.id)
      expect(yield* service.get(ann.id, group(g.id))).toEqual({
        chat: group(g.id),
        mentions: true,
        aboutMe: false,
        words: "",
      })
      expect((yield* service.get(ann.id, conversation(chat.id))).mentions).toBe(false)
    }),
  )

  it.effect("keeps what I set, per chat and per person", () =>
    Effect.gen(function* () {
      const service = yield* MuteExceptionsService
      const { people, group: g } = yield* groupWith(["ann", "ben"])
      const [ann, ben] = people as [(typeof people)[0], (typeof people)[0]]
      const mine = { chat: group(g.id), mentions: false, aboutMe: true, words: "  the demo time changes " }
      const kept = { ...mine, words: "the demo time changes" }
      expect(yield* service.set(ann.id, mine)).toEqual(kept)
      expect(yield* service.get(ann.id, group(g.id))).toEqual(kept)
      yield* service.set(ann.id, { ...mine, words: "" })
      expect((yield* service.get(ann.id, group(g.id))).words).toBe("")
      expect((yield* service.get(ben.id, group(g.id))).aboutMe).toBe(false)
    }),
  )

  it.effect("refuses a chat that isn't mine, and a Room, whose Group has them", () =>
    Effect.gen(function* () {
      const service = yield* MuteExceptionsService
      const { people, group: g, rooms } = yield* groupWith(["ann", "ben"])
      const cat = yield* person("cat")
      const chat = yield* (yield* ConversationService).openChat(people[0]!.id, people[1]!.id)
      for (const ref of [group(g.id), conversation(chat.id)]) {
        expect(yield* Effect.flip(service.get(cat.id, ref))).toMatchObject({ _tag: "Invalid" })
        const set = service.set(cat.id, { chat: ref, mentions: true, aboutMe: false, words: "" })
        expect(yield* Effect.flip(set)).toMatchObject({ _tag: "Invalid" })
      }
      const room = conversation(rooms[0]!.conversationId)
      expect(yield* Effect.flip(service.get(people[0]!.id, room))).toMatchObject({ _tag: "Invalid" })
    }),
  )
})
