import { it } from "@effect/vitest"
import { Schema } from "effect"
import { Conversation } from "../conversations/Conversation.ts"
import type { ConversationId, Message, MessageId, PersonId } from "@nawah/contracts"
import { NawahRpcs } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { flush, groupWith, listen, person, send, TestApp } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MessageService, rateCheck, RATE_LIMIT } from "./MessageService.ts"

it.layer(TestApp, { timeout: 120_000 })("MessageService", (it) => {
  it.effect("send, edit, delete and react", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const conversationId = room!.conversationId

      const m = yield* send(ann!.id, conversationId, "hello", { clientId: "client-0001" })
      expect(m).toMatchObject({
        seq: 1,
        body: "hello",
        authorId: ann!.id,
        kind: "text",
        editedAt: null,
        deletedAt: null,
      })

      const edited = yield* messages.edit(ann!.id, m.id, "hello world")
      expect(edited.body).toBe("hello world")
      expect(edited.editedAt).not.toBeNull()

      const r1 = yield* messages.react(ben!.id, m.id, "👍", true)
      yield* messages.react(ann!.id, m.id, "👍", true)
      yield* messages.react(ann!.id, m.id, "🎉", true)
      expect(r1.reactions).toEqual([{ emoji: "👍", memberIds: [ben!.id], sticker: null }])
      const r2 = yield* messages.react(ben!.id, m.id, "👍", false)
      expect(r2.reactions.map((r) => [r.emoji, r.memberIds.length]).sort()).toEqual([
        ["🎉", 1],
        ["👍", 1],
      ])

      yield* messages.delete(ann!.id, m.id)
      const [gone] = yield* messages.list(ben!.id, conversationId, null, 10)
      expect(gone).toMatchObject({ body: "", deletedAt: expect.any(Number) })
      // A deleted message can be neither edited nor reacted to.
      expect((yield* Effect.flip(messages.edit(ann!.id, m.id, "again")))._tag).toBe("Invalid")
      expect((yield* Effect.flip(messages.react(ben!.id, m.id, "👍", true)))._tag).toBe("Invalid")
    }),
  )

  it.effect("a Group admin can delete someone else's message; a plain member can't", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [owner, ben, cy],
        rooms: [room],
      } = yield* groupWith(["own", "ben", "cy"])
      const byBen = yield* send(ben!.id, room!.conversationId, "from ben")
      expect((yield* Effect.flip(messages.delete(cy!.id, byBen.id)))._tag).toBe("Forbidden")
      yield* messages.delete(owner!.id, byBen.id)
      const [after] = yield* messages.list(cy!.id, room!.conversationId, null, 10)
      expect(after!.deletedAt).not.toBeNull()
    }),
  )

  it.effect("50 concurrent sends get gapless seqs 1..50", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people,
        rooms: [room],
      } = yield* groupWith(["a", "b", "c", "d", "e"])
      // 5 people x 10 messages: stays under the per-person rate limit.
      const sent = yield* Effect.all(
        Array.from({ length: 50 }, (_, i) => send(people[i % 5]!.id, room!.conversationId, `m${i}`)),
        { concurrency: "unbounded" },
      )
      expect(sent.map((m) => m.seq).sort((x, y) => x - y)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1))
      const page = yield* messages.list(people[0]!.id, room!.conversationId, null, 100)
      expect(page.map((m) => m.seq)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1))
    }),
  )

  it.effect("sends are idempotent by clientId", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const first = yield* send(ann!.id, room!.conversationId, "once", { clientId: "same-key-1" })
      const again = yield* send(ann!.id, room!.conversationId, "once", { clientId: "same-key-1" })
      expect(again.id).toBe(first.id)
      // Sent in parallel, still one message.
      const [p1, p2] = yield* Effect.all(
        [
          send(ann!.id, room!.conversationId, "twice", { clientId: "same-key-2" }),
          send(ann!.id, room!.conversationId, "twice", { clientId: "same-key-2" }),
        ],
        { concurrency: "unbounded" },
      )
      expect(p1.id).toBe(p2.id)
      // The key belongs to its author.
      const other = yield* send(ben!.id, room!.conversationId, "mine", { clientId: "same-key-1" })
      expect(other.id).not.toBe(first.id)
      const all = yield* messages.list(ann!.id, room!.conversationId, null, 50)
      expect(all.map((m) => m.seq)).toEqual([1, 2, 3])
    }),
  )

  it.effect("rate limit: 21st message in 10 s is refused, and allowed again after the window", () =>
    Effect.gen(function* () {
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      for (let i = 0; i < RATE_LIMIT.messages; i++) yield* send(ann!.id, room!.conversationId, `m${i}`)
      const refused = yield* Effect.flip(send(ann!.id, room!.conversationId, "too many"))
      expect(refused).toMatchObject({ _tag: "RateLimited" })
      yield* TestClock.adjust(RATE_LIMIT.windowMs + 1)
      expect((yield* send(ann!.id, room!.conversationId, "fine again")).seq).toBe(RATE_LIMIT.messages + 1)
    }),
  )

  it("rateCheck is a sliding window", () => {
    const full = Array.from({ length: RATE_LIMIT.messages }, (_, i) => i)
    expect(rateCheck(full, 5).ok).toBe(false)
    expect(rateCheck(full, RATE_LIMIT.windowMs + 5).ok).toBe(true)
  })

  it.effect("thread counters, and Also send to room shows in the main flow", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const root = yield* send(ann!.id, c, "root")
      const r1 = yield* send(ben!.id, c, "thread only", { threadRootId: root.id })
      const r2 = yield* send(ben!.id, c, "also in room", { threadRootId: root.id, alsoSentToRoom: true })
      expect(r1).toMatchObject({ threadRootId: root.id, alsoSentToRoom: false })
      expect(r2.alsoSentToRoom).toBe(true)

      const main = yield* messages.list(ann!.id, c, null, 50)
      expect(main.map((m) => m.body)).toEqual(["root", "also in room"])
      expect(main[0]).toMatchObject({ replyCount: 2, lastReplyAt: expect.any(Number) })

      const thread = yield* messages.thread(ann!.id, root.id, null, 50)
      expect(thread.root.replyCount).toBe(2)
      expect(thread.replies.map((m) => m.body)).toEqual(["thread only", "also in room"])

      // Deleting a reply lowers the count.
      yield* messages.delete(ben!.id, r1.id)
      expect((yield* messages.thread(ann!.id, root.id, null, 50)).root.replyCount).toBe(1)
    }),
  )

  it.effect("a member names a thread; anyone outside, a reply, a deleted root and a long title are refused", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const outsider = yield* person("zed")
      const c = room!.conversationId
      const root = yield* send(ann!.id, c, "root")
      const reply = yield* send(ben!.id, c, "reply", { threadRootId: root.id })
      const seen = yield* listen(ann!.id)

      expect(root.threadTitle).toBeNull()
      const named = yield* messages.rename(ben!.id, root.id, "  Release plan  ")
      expect(named.threadTitle).toBe("Release plan")
      expect((yield* messages.thread(ann!.id, root.id, null, 10)).root.threadTitle).toBe("Release plan")
      yield* flush
      expect(seen.some((e) => e._tag === "MessageUpserted" && e.message.threadTitle === "Release plan")).toBe(true)
      expect((yield* messages.rename(ann!.id, root.id, null)).threadTitle).toBeNull()

      expect((yield* Effect.flip(messages.rename(outsider.id, root.id, "x")))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(messages.rename(ann!.id, reply.id, "x")))._tag).toBe("Invalid")
      expect((yield* Effect.flip(messages.rename(ann!.id, root.id, "x".repeat(121))))._tag).toBe("Invalid")
      yield* messages.delete(ann!.id, root.id)
      expect((yield* Effect.flip(messages.rename(ann!.id, root.id, "again")))._tag).toBe("Invalid")
    }),
  )

  it.effect(
    "search finds text in the flow and threads, newest first; skips deleted; % and _ are plain; outsiders refused",
    () =>
      Effect.gen(function* () {
        const messages = yield* MessageService
        const {
          people: [ann, ben],
          rooms: [room],
        } = yield* groupWith(["ann", "ben"])
        const outsider = yield* person("zed")
        const c = room!.conversationId
        const root = yield* send(ann!.id, c, "Launch plan for Friday")
        yield* send(ben!.id, c, "the LAUNCH moves", { threadRootId: root.id })
        const gone = yield* send(ben!.id, c, "launch typo")
        yield* messages.delete(ben!.id, gone.id)
        yield* send(ann!.id, c, "unrelated")
        yield* send(ann!.id, c, "50% done_now")

        const hits = yield* messages.search(ann!.id, c, " launch ", 20)
        expect(hits.map((m) => m.body)).toEqual(["the LAUNCH moves", "Launch plan for Friday"])
        expect(hits[0]!.threadRootId).toBe(root.id)
        expect((yield* messages.search(ann!.id, c, "launch", 1)).length).toBe(1)
        expect((yield* messages.search(ann!.id, c, "0%", 20)).map((m) => m.body)).toEqual(["50% done_now"])
        expect(yield* messages.search(ann!.id, c, "d_n", 20)).toEqual([])
        expect((yield* Effect.flip(messages.search(outsider.id, c, "launch", 20)))._tag).toBe("Forbidden")
        // Too short once trimmed: not a match-everything `%%`.
        for (const q of ["   ", " a ", ""])
          expect((yield* Effect.flip(messages.search(ann!.id, c, q, 20)))._tag).toBe("Invalid")
      }),
  )

  it.effect("T3's title names a thread until a member does", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann"])
      const root = yield* send(ann!.id, room!.conversationId, "root")
      yield* messages.setThreadTitleFromT3(root.id, "From T3")
      expect((yield* messages.thread(ann!.id, root.id, null, 10)).root.threadTitle).toBe("From T3")
      yield* messages.setThreadTitleFromT3(root.id, "T3 again")
      expect((yield* messages.thread(ann!.id, root.id, null, 10)).root.threadTitle).toBe("T3 again")
      yield* messages.rename(ann!.id, root.id, "Mine")
      yield* messages.setThreadTitleFromT3(root.id, "T3 late")
      expect((yield* messages.thread(ann!.id, root.id, null, 10)).root.threadTitle).toBe("Mine")
      // Clearing the member's name hands the title back to T3.
      yield* messages.rename(ann!.id, root.id, null)
      yield* messages.setThreadTitleFromT3(root.id, "T3 after clear")
      expect((yield* messages.thread(ann!.id, root.id, null, 10)).root.threadTitle).toBe("T3 after clear")
    }),
  )

  it.effect("deleting a named thread root clears its title, member's and T3's alike", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = room!.conversationId
      const mine = yield* send(ann!.id, c, "secret one")
      const t3 = yield* send(ann!.id, c, "secret two")
      yield* messages.rename(ann!.id, mine.id, "Mine")
      yield* messages.setThreadTitleFromT3(t3.id, "Secret two summary")
      yield* messages.delete(ann!.id, mine.id)
      yield* messages.delete(ann!.id, t3.id)
      // T3 keeps watching for up to 60 s: a title that lands after the delete must not bring the text back.
      yield* messages.setThreadTitleFromT3(t3.id, "Late summary")
      expect((yield* messages.thread(ann!.id, mine.id, null, 10)).root.threadTitle).toBeNull()
      expect((yield* messages.thread(ann!.id, t3.id, null, 10)).root.threadTitle).toBeNull()
    }),
  )

  it.effect("threads can't be nested or cross conversations", () =>
    Effect.gen(function* () {
      const {
        people: [ann],
        rooms: [r1, r2],
      } = yield* groupWith(["ann", "ben"], ["one", "two"])
      const root = yield* send(ann!.id, r1!.conversationId, "root")
      const reply = yield* send(ann!.id, r1!.conversationId, "reply", { threadRootId: root.id })
      expect((yield* Effect.flip(send(ann!.id, r1!.conversationId, "nested", { threadRootId: reply.id })))._tag).toBe(
        "Invalid",
      )
      expect((yield* Effect.flip(send(ann!.id, r2!.conversationId, "elsewhere", { threadRootId: root.id })))._tag).toBe(
        "NotFound",
      )
    }),
  )

  it.effect("mentions create inbox items, never for yourself or for non-members", () =>
    Effect.gen(function* () {
      const inbox = yield* InboxService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const outsider = yield* person("out")
      const m = yield* send(
        ann!.id,
        room!.conversationId,
        `hi @${ben!.handle} and @${ann!.handle} and @${outsider.handle} and @nobody_here`,
      )
      expect(m.mentions.map((x) => x.memberId)).toEqual([ben!.id, ann!.id])
      expect(m.mentions[0]).toMatchObject({ start: 3, end: 3 + 1 + ben!.handle.length })

      const benItems = yield* inbox.list(ben!.id, null, 20)
      expect(benItems).toHaveLength(1)
      expect(benItems[0]).toMatchObject({
        kind: "mention",
        actorId: ann!.id,
        messageId: m.id,
        conversationId: room!.conversationId,
      })
      expect(yield* inbox.list(ann!.id, null, 20)).toHaveLength(0)
      expect(yield* inbox.list(outsider.id, null, 20)).toHaveLength(0)

      // Only the owner of an item can mark it read.
      yield* inbox.markRead(ann!.id, [benItems[0]!.id])
      expect((yield* inbox.list(ben!.id, null, 20))[0]!.readAt).toBeNull()
      yield* inbox.markRead(ben!.id, [benItems[0]!.id])
      expect((yield* inbox.list(ben!.id, null, 20))[0]!.readAt).not.toBeNull()
    }),
  )

  it.effect("a reply to my message creates one reply item; a mention in it wins over the reply", () =>
    Effect.gen(function* () {
      const inbox = yield* InboxService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const root = yield* send(ann!.id, room!.conversationId, "question")
      yield* send(ben!.id, room!.conversationId, "answer", { threadRootId: root.id })
      yield* send(ben!.id, room!.conversationId, `@${ann!.handle} more`, { threadRootId: root.id })
      yield* send(ann!.id, room!.conversationId, "own reply", { threadRootId: root.id })
      const items = yield* inbox.list(ann!.id, null, 20)
      expect(items.map((i) => i.kind).sort()).toEqual(["mention", "reply"])
      // The root's author is notified, not the other repliers.
      expect(yield* inbox.list(ben!.id, null, 20)).toHaveLength(0)
    }),
  )

  it.effect("deny: a non-member can't read, send, edit, react or open a thread", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const eve = yield* person("eve")
      const m = yield* send(ann!.id, room!.conversationId, "secret")
      const c = room!.conversationId
      const tags = yield* Effect.all([
        Effect.flip(messages.list(eve.id, c, null, 10)),
        Effect.flip(send(eve.id, c, "let me in")),
        Effect.flip(messages.edit(eve.id, m.id, "hacked")),
        Effect.flip(messages.delete(eve.id, m.id)),
        Effect.flip(messages.react(eve.id, m.id, "👍", true)),
        Effect.flip(messages.thread(eve.id, m.id, null, 10)),
      ])
      expect(tags.map((e) => e._tag)).toEqual(Array(6).fill("Forbidden"))
      const [still] = yield* messages.list(ann!.id, c, null, 10)
      expect(still).toMatchObject({ body: "secret", editedAt: null, deletedAt: null, reactions: [] })
    }),
  )

  it.effect("deny: a member can't edit someone else's message", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const m = yield* send(ann!.id, room!.conversationId, "mine")
      expect((yield* Effect.flip(messages.edit(ben!.id, m.id, "not yours")))._tag).toBe("Forbidden")
      expect((yield* messages.list(ann!.id, room!.conversationId, null, 10))[0]!.body).toBe("mine")
    }),
  )

  it.effect("a member who left can no longer read", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const messages = yield* MessageService
      const {
        people: [, ben],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      expect(yield* messages.list(ben!.id, room!.conversationId, null, 10)).toEqual([])
      yield* groups.leave(ben!.id, group.id)
      expect((yield* Effect.flip(messages.list(ben!.id, room!.conversationId, null, 10)))._tag).toBe("Forbidden")
    }),
  )

  it.effect("lists are paged by seq", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben, cy],
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cy"])
      for (let i = 0; i < 9; i++) yield* send([ann, ben, cy][i % 3]!.id, room!.conversationId, `m${i}`)
      const newest = yield* messages.list(ann!.id, room!.conversationId, null, 4)
      expect(newest.map((m) => m.seq)).toEqual([6, 7, 8, 9])
      const older = yield* messages.list(ann!.id, room!.conversationId, 6, 4)
      expect(older.map((m) => m.seq)).toEqual([2, 3, 4, 5])
    }),
  )

  it.effect("setBody leaves a deleted message blank and publishes nothing for it", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann"])
      const m = yield* send(ann!.id, room!.conversationId, "secret")
      yield* messages.delete(ann!.id, m.id)
      const seen = yield* listen(ann!.id)
      yield* messages.setBody(m.id, "zombie text", false)
      yield* flush
      expect(seen).toEqual([])
      const [gone] = yield* messages.list(ann!.id, room!.conversationId, null, 10)
      expect(gone).toMatchObject({ body: "", deletedAt: expect.any(Number) })
    }),
  )

  it.effect("an edit refreshes the Inbox preview and a delete blanks it", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const inbox = yield* InboxService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const m = yield* send(ann!.id, room!.conversationId, `@${ben!.handle} the old secret`)
      const preview = () => inbox.list(ben!.id, null, 10).pipe(Effect.map((items) => items.map((i) => i.preview)))
      expect(yield* preview()).toEqual([`@${ben!.handle} the old secret`])
      yield* messages.edit(ann!.id, m.id, `@${ben!.handle} the new text`)
      expect(yield* preview()).toEqual([`@${ben!.handle} the new text`])
      yield* messages.delete(ann!.id, m.id)
      expect(yield* preview()).toEqual([""])
    }),
  )

  it.effect("a resend of a stored message returns it even when the sender is rate limited", () =>
    Effect.gen(function* () {
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann"])
      const cid = room!.conversationId
      const first = yield* send(ann!.id, cid, "first", { clientId: "client-dedupe-1" })
      for (let i = 1; i < RATE_LIMIT.messages; i++) yield* send(ann!.id, cid, `m${i}`)
      expect((yield* Effect.flip(send(ann!.id, cid, "one too many")))._tag).toBe("RateLimited")
      const again = yield* send(ann!.id, cid, "first", { clientId: "client-dedupe-1" })
      expect(again.id).toBe(first.id)
    }),
  )

  it.effect("concurrent sends with one clientId store one message, return it to all, and leave no seq gap", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann"])
      const cid = room!.conversationId
      const input = {
        conversationId: cid,
        authorId: ann!.id,
        body: "once",
        clientId: "client-race-1",
        threadRootId: null,
        alsoSentToRoom: false,
      }
      // Straight at the service: the Conversation entity would serialize these and hide the race.
      const results = yield* Effect.all(
        Array.from({ length: 6 }, () => messages.send(input)),
        { concurrency: "unbounded" },
      )
      expect(new Set(results.map((m) => m.id)).size).toBe(1)
      expect(yield* sql`SELECT 1 FROM messages WHERE conversation_id = ${cid}`).toHaveLength(1)
      const next = yield* send(ann!.id, cid, "after")
      expect(next.seq).toBe(2)
    }),
  )

  it.effect("a thread reply under a deleted root is refused", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann"])
      const cid = room!.conversationId
      const root = yield* send(ann!.id, cid, "root")
      yield* messages.delete(ann!.id, root.id)
      const error = yield* Effect.flip(send(ann!.id, cid, "reply", { threadRootId: root.id }))
      expect(error).toMatchObject({ _tag: "Invalid", message: "This message was deleted" })
    }),
  )

  it.effect("a reply quotes a message of its own flow, and the quote follows edits and deletes", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const cid = room!.conversationId
      const long = "x".repeat(300)
      const q = yield* send(ann!.id, cid, long)
      const r = yield* send(ben!.id, cid, "yes", { replyToId: q.id })
      expect(r.replyTo).toEqual({ id: q.id, authorId: ann!.id, excerpt: "x".repeat(200), deleted: false })
      expect(q.replyTo).toBeNull()

      // In a thread: the root and a reply of that thread can be quoted.
      const root = yield* send(ann!.id, cid, "root")
      const t1 = yield* send(ben!.id, cid, "t1", { threadRootId: root.id, replyToId: root.id })
      const t2 = yield* send(ann!.id, cid, "t2", { threadRootId: root.id, replyToId: t1.id })
      expect([t1.replyTo?.id, t2.replyTo?.id]).toEqual([root.id, t1.id])
      // A thread reply sent also to the room is quotable from the main flow.
      const both = yield* send(ben!.id, cid, "both", { threadRootId: root.id, alsoSentToRoom: true })
      expect((yield* send(ann!.id, cid, "ok", { replyToId: both.id })).replyTo?.id).toBe(both.id)

      // Open clients hear the reply again with the new quote, on edit and on delete.
      const seen = yield* listen(ben!.id)
      const quoteOf = () =>
        seen.flatMap((e) => (e._tag === "MessageUpserted" && e.message.id === r.id ? [e.message.replyTo] : []))
      yield* messages.edit(ann!.id, q.id, "edited")
      yield* flush
      expect(quoteOf().at(-1)).toMatchObject({ excerpt: "edited", deleted: false })
      yield* messages.delete(ann!.id, q.id)
      yield* flush
      expect(quoteOf().at(-1)).toMatchObject({ excerpt: "", deleted: true })
      const [reread] = (yield* messages.list(ben!.id, cid, null, 100)).filter((m) => m.id === r.id)
      expect(reread!.replyTo).toEqual({ id: q.id, authorId: ann!.id, excerpt: "", deleted: true })
    }),
  )

  it.effect("deny: a quote must exist here, in the same flow, and not be deleted", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann],
        rooms: [room, other],
      } = yield* groupWith(["ann"], ["general", "other"])
      const cid = room!.conversationId
      const main = yield* send(ann!.id, cid, "main")
      const root = yield* send(ann!.id, cid, "root")
      const root2 = yield* send(ann!.id, cid, "root2")
      const inThread = yield* send(ann!.id, cid, "only in thread", { threadRootId: root.id })
      const foreign = yield* send(ann!.id, other!.conversationId, "elsewhere")
      const tag = (opts: Parameters<typeof send>[3]) => Effect.flip(send(ann!.id, cid, "x", opts))

      expect(yield* tag({ replyToId: foreign.id })).toMatchObject({ _tag: "NotFound" })
      expect(yield* tag({ replyToId: "m_nope" as typeof main.id })).toMatchObject({ _tag: "NotFound" })
      const wrongFlow = { _tag: "Invalid", message: "You can only reply to a message here" }
      expect(yield* tag({ replyToId: inThread.id })).toMatchObject(wrongFlow)
      expect(yield* tag({ threadRootId: root.id, replyToId: main.id })).toMatchObject(wrongFlow)
      expect(yield* tag({ threadRootId: root.id, replyToId: root2.id })).toMatchObject(wrongFlow)
      yield* messages.delete(ann!.id, main.id)
      expect(yield* tag({ replyToId: main.id })).toMatchObject({ _tag: "Invalid", message: "This message was deleted" })
    }),
  )

  it.effect("a quote notifies its author once: not myself, and a mention wins", () =>
    Effect.gen(function* () {
      const inbox = yield* InboxService
      const {
        people: [ann, ben, cy],
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cy"])
      const cid = room!.conversationId
      const q = yield* send(ann!.id, cid, "question")
      yield* send(ben!.id, cid, "answer", { replyToId: q.id })
      yield* send(ann!.id, cid, "to self", { replyToId: q.id })
      expect((yield* inbox.list(ann!.id, null, 20)).map((i) => i.kind)).toEqual(["reply"])
      const q2 = yield* send(cy!.id, cid, "another")
      yield* send(ben!.id, cid, `@${cy!.handle} hi`, { replyToId: q2.id })
      expect((yield* inbox.list(cy!.id, null, 20)).map((i) => i.kind)).toEqual(["mention"])
    }),
  )

  /** Forwards through the Conversation entity of the target, like the RPC handler does. */
  const forward = (
    me: PersonId,
    ids: ReadonlyArray<MessageId>,
    to: ConversationId,
    hideSender: boolean,
    clientId = "fwd-client-1",
  ) =>
    Effect.gen(function* () {
      const client = yield* Conversation.client
      return (yield* client(to).Forward({
        actor: me,
        messageIds: ids,
        toConversationId: to,
        hideSender,
        clientId,
      })) as ReadonlyArray<Message>
    })

  it.effect("forward copies in order, labelled with the author; a forwarded copy keeps the first author", () =>
    Effect.gen(function* () {
      const {
        people: [ann, ben],
        rooms: [a, b],
      } = yield* groupWith(["ann", "ben"], ["a", "b"])
      const m1 = yield* send(ann!.id, a!.conversationId, "one")
      const m2 = yield* send(ben!.id, a!.conversationId, `two @${ann!.handle}`)
      const events = yield* listen(ann!.id)
      const copies = yield* forward(ben!.id, [m1.id, m2.id], b!.conversationId, false)
      expect(copies.map((c) => [c.seq, c.body, c.authorId, c.forwardedFrom, c.threadRootId, c.replyTo])).toEqual([
        [1, "one", ben!.id, ann!.id, null, null],
        [2, `two @${ann!.handle}`, ben!.id, ben!.id, null, null],
      ])
      // A copy mentions no one, so nobody is notified again (Telegram).
      expect(copies[1]!.mentions).toEqual([])
      yield* flush
      expect(events.filter((e) => e._tag === "MessageUpserted" && e.message.forwardedFrom !== null)).toHaveLength(2)
      // Forwarding the copy again names ann, not ben.
      const again = yield* forward(ann!.id, [copies[0]!.id], a!.conversationId, false, "fwd-client-2")
      expect(again[0]!.forwardedFrom).toBe(ann!.id)
      const viaBen = yield* forward(ann!.id, [copies[1]!.id], a!.conversationId, false, "fwd-client-3")
      expect(viaBen[0]!.forwardedFrom).toBe(ben!.id)
      // A normal send is not forwarded.
      expect((yield* send(ann!.id, a!.conversationId, "plain")).forwardedFrom).toBeNull()
    }),
  )

  it.effect("forward with hideSender sends plain copies", () =>
    Effect.gen(function* () {
      const {
        people: [ann],
        rooms: [a, b],
      } = yield* groupWith(["ann"], ["a", "b"])
      const m = yield* send(ann!.id, a!.conversationId, "hi")
      const [copy] = yield* forward(ann!.id, [m.id], b!.conversationId, true)
      expect(copy).toMatchObject({ body: "hi", forwardedFrom: null })
      const [listed] = yield* (yield* MessageService).list(ann!.id, b!.conversationId, null, 10)
      expect(listed!.forwardedFrom).toBeNull()
    }),
  )

  it.effect("forward is idempotent by clientId, even after the source is deleted", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann],
        rooms: [a, b],
      } = yield* groupWith(["ann"], ["a", "b"])
      const m1 = yield* send(ann!.id, a!.conversationId, "one")
      const m2 = yield* send(ann!.id, a!.conversationId, "two")
      const first = yield* forward(ann!.id, [m1.id, m2.id], b!.conversationId, false)
      yield* messages.delete(ann!.id, m1.id)
      const second = yield* forward(ann!.id, [m1.id, m2.id], b!.conversationId, false)
      expect(second.map((c) => c.id)).toEqual(first.map((c) => c.id))
      expect(yield* messages.list(ann!.id, b!.conversationId, null, 10)).toHaveLength(2)
    }),
  )

  it.effect("forward refuses people outside the source or the target, deleted and non-text messages", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [a, b],
      } = yield* groupWith(["ann", "ben"], ["a", "b"])
      const outsider = yield* person("zed")
      const m = yield* send(ann!.id, a!.conversationId, "secret")
      const tag = (e: Effect.Effect<unknown, any, any>) => Effect.map(Effect.flip(e), (x: { _tag: string }) => x._tag)
      // Not in the source conversation, nor in the target.
      expect(yield* tag(forward(outsider.id, [m.id], b!.conversationId, false))).toBe("Forbidden")
      const {
        people: [amy],
        rooms: [other],
      } = yield* groupWith(["amy"])
      expect(yield* tag(forward(ann!.id, [m.id], other!.conversationId, false, "fwd-client-4"))).toBe("Forbidden")
      expect(yield* tag(forward(ann!.id, ["m_missing" as MessageId], b!.conversationId, false, "fwd-client-5"))).toBe(
        "NotFound",
      )
      // In the target but not in the source: the message's conversation is not mine to read.
      const foreign = yield* send(amy!.id, other!.conversationId, "private")
      expect(yield* tag(forward(ben!.id, [foreign.id], b!.conversationId, false, "fwd-client-7"))).toBe("Forbidden")
      // Deleted, streaming, approval and bot-step messages are Invalid.
      const gone = yield* send(ann!.id, a!.conversationId, "gone")
      yield* messages.delete(ann!.id, gone.id)
      expect(yield* tag(forward(ben!.id, [gone.id], b!.conversationId, false, "fwd-client-6"))).toBe("Invalid")
      for (const kind of ["approval", "bot-step"] as const) {
        const odd = yield* messages.send({
          conversationId: a!.conversationId,
          authorId: ann!.id,
          body: "x",
          clientId: null,
          threadRootId: null,
          alsoSentToRoom: false,
          kind,
        })
        expect(yield* tag(forward(ben!.id, [m.id, odd.id], b!.conversationId, false, `fwd-${kind}-1`))).toBe("Invalid")
      }
      const writing = yield* messages.send({
        conversationId: a!.conversationId,
        authorId: ann!.id,
        body: "half a rep",
        clientId: null,
        threadRootId: null,
        alsoSentToRoom: false,
        kind: "bot-reply",
        streaming: true,
      })
      expect(yield* tag(forward(ben!.id, [writing.id], b!.conversationId, false, "fwd-client-8"))).toBe("Invalid")
      // Nothing was copied by any refused call.
      expect(yield* messages.list(ben!.id, b!.conversationId, null, 10)).toHaveLength(0)
    }),
  )

  it("forward needs 1 to 100 messages", () => {
    const decode = Schema.decodeUnknownSync(NawahRpcs.requests.get("messages.forward")!.payloadSchema)
    const base = { toConversationId: "c_1", hideSender: false, clientId: "fwd-client-1" }
    expect(() => decode({ ...base, messageIds: [] })).toThrow()
    expect(() => decode({ ...base, messageIds: Array.from({ length: 101 }, (_, i) => `m_${i}`) })).toThrow()
    expect(() => decode({ ...base, messageIds: ["m_1"] })).not.toThrow()
  })
})
