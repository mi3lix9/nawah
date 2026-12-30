import { it } from "@effect/vitest"
import type { ConversationId, Message, Person } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { flush, groupWith, listen, makeAdmin, send, TestApp } from "../../test/support.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { PinService } from "../messages/PinService.ts"
import { BlocksService } from "./BlocksService.ts"

/** `me`'s "@" marker in a conversation, and the Threads they follow there. */
const marks = (me: Person, conversationId: ConversationId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const [p] = yield* sql<{ lastMentionSeq: number }>`
      SELECT last_mention_seq FROM participants WHERE conversation_id = ${conversationId} AND member_id = ${me.id}`
    const follows = yield* sql<{ rootId: string }>`SELECT root_id FROM thread_subscriptions WHERE member_id = ${me.id}`
    return { at: p?.lastMentionSeq ?? 0, follows: follows.map((f) => f.rootId) }
  })

it.layer(TestApp, { timeout: 120_000 })("a block where both of us still are", (it) => {
  it.effect("their mentions, replies and pins don't reach me in a Room; everybody else's do", () =>
    Effect.gen(function* () {
      const inbox = yield* InboxService
      const blocks = yield* BlocksService
      const { people, group, rooms } = yield* groupWith(["ann", "ben", "cy"])
      const [ann, ben, cy] = people as [Person, Person, Person]
      const room = rooms[0]!.conversationId
      yield* makeAdmin(group.id, ben.id)
      const mine = yield* send(ann.id, room, "a message of mine")
      yield* send(ben.id, room, `@${ann.handle} before the block`)
      expect(yield* inbox.list(ann.id, null, 20)).toHaveLength(1)

      yield* blocks.add(ann.id, ben.id)
      // What was there is hidden too, until the block goes.
      expect(yield* inbox.list(ann.id, null, 20)).toHaveLength(0)
      const before = yield* marks(ann, room)
      const seen = yield* listen(ann.id)
      const root = yield* send(cy.id, room, "a thread")
      const theirs = [
        yield* send(ben.id, room, `@${ann.handle} hey`),
        yield* send(ben.id, room, "quoting you", { replyToId: mine.id }),
        yield* send(ben.id, room, `@${ann.handle} in a thread`, { threadRootId: root.id }),
      ]
      yield* (yield* PinService).pin(ben.id, theirs[0]!.id, true, true, false)
      yield* flush
      expect(yield* inbox.list(ann.id, null, 20)).toHaveLength(0)
      expect(seen.filter((e) => e._tag === "InboxCreated")).toHaveLength(0)
      expect(yield* marks(ann, room)).toEqual(before)
      // The messages themselves arrive: the app folds them, and a moderator can open them.
      const got = seen.flatMap((e) => (e._tag === "MessageUpserted" ? [(e.message as Message).id] : []))
      expect(got).toEqual(expect.arrayContaining(theirs.map((m) => m.id)))

      yield* send(ben.id, room, `@${cy.handle} and you`)
      expect(yield* inbox.list(cy.id, null, 20)).not.toHaveLength(0)
      yield* send(cy.id, room, `@${ann.handle} from somebody else`)
      expect((yield* inbox.list(ann.id, null, 20)).map((i) => i.actorId as string)).toEqual([cy.id])
      // It is one way: whoever I blocked still hears of me, and isn't told.
      yield* send(ann.id, room, `@${ben.handle} hello`)
      expect((yield* inbox.list(ben.id, null, 20)).map((i) => i.actorId as string)).toContain(ann.id)

      yield* blocks.remove(ann.id, ben.id)
      expect(yield* inbox.list(ann.id, null, 20)).toHaveLength(2)
    }),
  )

  it.effect("nor their comments under my post", () =>
    Effect.gen(function* () {
      const inbox = yield* InboxService
      const channels = yield* ChannelService
      const { people } = yield* groupWith(["ann", "ben"])
      const [ann, ben] = people as [Person, Person]
      const { channel } = yield* channels.create(ann.id, {
        name: "News",
        handle: `bl_${Math.random().toString(36).slice(2, 8)}`,
        about: null,
        visibility: "public",
      })
      yield* channels.join(ben.id, { channelId: channel.id, code: null, showIn: "both", topics: null })
      const post = yield* send(ann.id, channel.conversationId, "a post")
      yield* (yield* BlocksService).add(ann.id, ben.id)
      yield* send(ben.id, channel.conversationId, `@${ann.handle} a comment`, { threadRootId: post.id })
      expect(yield* inbox.list(ann.id, null, 20)).toHaveLength(0)
      const { replies } = yield* (yield* MessageService).thread(ann.id, post.id, null, 10)
      expect(replies).toHaveLength(1)
    }),
  )
})
