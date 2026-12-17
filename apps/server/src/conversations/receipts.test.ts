import { it } from "@effect/vitest"
import type { ConversationId, LiveEvent, MemberId, PersonId } from "@nawah/contracts"
import { Clock, Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { botWorld, waitFor } from "../../test/bots.ts"
import { flush, groupWith, listen, person, send, TestApp } from "../../test/support.ts"
import { MessageService } from "../messages/MessageService.ts"
import { asMember } from "../util.ts"
import { ConversationService } from "./ConversationService.ts"

const changes = (seen: ReadonlyArray<LiveEvent>) =>
  seen.flatMap((e) => (e._tag === "ReceiptChanged" ? [e.receipt] : []))

const marksOf = (viewer: PersonId, conversationId: ConversationId) =>
  Effect.flatMap(Effect.service(ConversationService), (c) => c.get(viewer, conversationId)).pipe(
    Effect.map((r) => new Map(r.receipts.map((x) => [x.memberId as string, [x.deliveredSeq, x.readSeq]] as const))),
  )

const tag = <A, E extends { _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.flip(self).pipe(Effect.map((e) => e._tag))

it.layer(TestApp, { timeout: 120_000 })("receipts", (it) => {
  it.effect("marks only move forward and are clamped; markRead moves delivered too", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const {
        people: [ann, ben, cy],
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cy"])
      const cid = room!.conversationId
      for (const n of [1, 2, 3]) yield* send(ann!.id, cid, `m${n}`)
      const mark = (seq: number) => conversations.markDelivered(ben!.id, [{ conversationId: cid, seq }])
      const ben_ = () => marksOf(ann!.id, cid).pipe(Effect.map((m) => m.get(ben!.id)))

      yield* mark(2)
      expect(yield* ben_()).toEqual([2, 0])
      yield* mark(1) // backwards: ignored
      expect(yield* ben_()).toEqual([2, 0])
      yield* mark(-5)
      expect(yield* ben_()).toEqual([2, 0])
      yield* mark(99) // beyond the end: clamped to the last seq
      expect(yield* ben_()).toEqual([3, 0])

      yield* conversations.markRead(ben!.id, cid, 2)
      expect(yield* ben_()).toEqual([3, 2])
      // Reading with nothing delivered yet delivers too.
      yield* conversations.markRead(cy!.id, cid, 2)
      expect((yield* marksOf(ann!.id, cid)).get(cy!.id)).toEqual([2, 2])
    }),
  )

  it.effect("ReceiptChanged goes to the authors of the covered main-flow messages, only when a mark moved", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const {
        people: [ann, ben, cy, dee],
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cy", "dee"])
      const cid = room!.conversationId
      const m1 = yield* send(ann!.id, cid, "from ann") // seq 1
      yield* send(ben!.id, cid, "from ben") // seq 2
      yield* send(dee!.id, cid, "thread only", { threadRootId: m1.id }) // seq 3, not main flow
      const [seenAnn, seenBen, seenCy, seenDee] = [
        yield* listen(ann!.id),
        yield* listen(ben!.id),
        yield* listen(cy!.id),
        yield* listen(dee!.id),
      ]

      yield* conversations.markDelivered(cy!.id, [{ conversationId: cid, seq: 3 }])
      yield* flush
      const first = { memberId: asMember(cy!.id) as MemberId, deliveredSeq: 3, readSeq: 0 }
      expect(changes(seenAnn)).toEqual([first])
      expect(changes(seenBen)).toEqual([first])
      expect(changes(seenCy)).toEqual([]) // not me
      expect(changes(seenDee)).toEqual([]) // wrote only in a thread

      yield* conversations.markRead(cy!.id, cid, 3)
      yield* flush
      const second = { ...first, readSeq: 3 }
      expect(changes(seenAnn)).toEqual([first, second])
      expect(changes(seenBen)).toEqual([first, second])
      // My other sessions still hear Read.
      expect(seenCy.some((e) => e._tag === "Read")).toBe(true)

      // Nothing moved: nothing for anyone.
      yield* conversations.markRead(cy!.id, cid, 3)
      yield* conversations.markDelivered(cy!.id, [{ conversationId: cid, seq: 2 }])
      yield* flush
      expect(changes(seenAnn)).toHaveLength(2)

      // A later message: only its author is told.
      yield* send(ann!.id, cid, "again") // seq 4: ann has now read ben's seq 2, so ben hears about ann
      yield* flush
      expect(changes(seenBen)).toHaveLength(3)
      yield* conversations.markRead(cy!.id, cid, 4)
      yield* flush
      expect(changes(seenAnn)).toHaveLength(3)
      expect(changes(seenBen)).toHaveLength(3)
      expect(changes(seenDee)).toEqual([])
    }),
  )

  it.effect("sending counts as reading what came before: the author of those messages is told", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const cid = room!.conversationId
      const t0 = yield* Clock.currentTimeMillis
      const first = yield* send(ben!.id, cid, "question") // seq 1
      const seenBen = yield* listen(ben!.id)
      yield* TestClock.adjust("1 seconds")
      yield* send(ann!.id, cid, "answer") // seq 2
      yield* flush
      expect(changes(seenBen)).toEqual([{ memberId: asMember(ann!.id), deliveredSeq: 2, readSeq: 2 }])
      expect((yield* messages.receipts(ben!.id, first.id))[0]).toMatchObject({
        deliveredAt: t0 + 1000,
        readAt: t0 + 1000,
      })
    }),
  )

  it.effect("get returns the marks of the others, not mine", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const {
        people: [ann, ben, cy],
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cy"])
      const cid = room!.conversationId
      yield* send(ann!.id, cid, "hi")
      yield* conversations.markRead(ben!.id, cid, 1)
      const seen = yield* conversations.get(ben!.id, cid)
      expect(seen.receipts.map((r) => r.memberId).sort()).toEqual([ann!.id, cy!.id].sort())
      expect(seen.receipts.find((r) => (r.memberId as string) === ann!.id)).toMatchObject({
        deliveredSeq: 1,
        readSeq: 1,
      }) // the author
      expect(seen.lastReadSeq).toBe(1)
      expect((yield* marksOf(ann!.id, cid)).get(ben!.id)).toEqual([1, 1])
    }),
  )

  it.effect("messages.receipts: times are those of the first mark that covered the message", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const messages = yield* MessageService
      const {
        people: [ann, ben, cy],
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cy"])
      const cid = room!.conversationId
      const t0 = yield* Clock.currentTimeMillis
      const m1 = yield* send(ann!.id, cid, "one")
      const m2 = yield* send(ann!.id, cid, "two")
      yield* TestClock.adjust("1 seconds") // t0+1000
      yield* conversations.markDelivered(ben!.id, [{ conversationId: cid, seq: 2 }])
      yield* TestClock.adjust("1 seconds") // t0+2000
      yield* conversations.markRead(ben!.id, cid, 1)
      yield* TestClock.adjust("1 seconds") // t0+3000
      yield* conversations.markRead(ben!.id, cid, 2)

      const of = (id: typeof m1.id) =>
        messages
          .receipts(ann!.id, id)
          .pipe(Effect.map((rs) => new Map(rs.map((r) => [r.memberId as string, r] as const))))
      const r1 = yield* of(m1.id)
      expect([...r1.keys()].sort()).toEqual([ben!.id, cy!.id].sort()) // not the author
      expect(r1.get(ben!.id)).toMatchObject({ deliveredAt: t0 + 1000, readAt: t0 + 2000 })
      expect(r1.get(cy!.id)).toMatchObject({ deliveredAt: null, readAt: null })
      expect((yield* of(m2.id)).get(ben!.id)).toMatchObject({ deliveredAt: t0 + 1000, readAt: t0 + 3000 })

      // Reading delivers in the same moment.
      yield* TestClock.adjust("1 seconds") // t0+4000
      yield* conversations.markRead(cy!.id, cid, 2)
      expect((yield* of(m1.id)).get(cy!.id)).toMatchObject({ deliveredAt: t0 + 4000, readAt: t0 + 4000 })
    }),
  )

  it.effect("DENY: a non-member can't mark, get or read receipts; a non-author can't read receipts", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const messages = yield* MessageService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const cid = room!.conversationId
      const m1 = yield* send(ann!.id, cid, "private")
      const outsider = yield* person("eve")
      const seenAnn = yield* listen(ann!.id)

      // Skipped silently, like a conversation I have left: no row, no event.
      yield* conversations.markDelivered(outsider.id, [{ conversationId: cid, seq: 1 }])
      yield* flush
      const rows = yield* sql<{ n: number }>`
        SELECT count(*)::int AS n FROM participants WHERE conversation_id = ${cid} AND member_id = ${outsider.id}`
      expect(rows[0]!.n).toBe(0)
      expect(changes(seenAnn)).toEqual([])
      expect(yield* tag(conversations.get(outsider.id, cid))).toBe("Forbidden")
      expect(yield* tag(messages.receipts(outsider.id, m1.id))).toBe("Forbidden")
      expect(yield* tag(messages.receipts(ben!.id, m1.id))).toBe("Forbidden") // a member, not the author
      expect(yield* tag(messages.receipts(ann!.id, "m_missing" as never))).toBe("NotFound")
      // An unknown conversation in a batch doesn't fail the marks next to it.
      yield* conversations.markDelivered(ben!.id, [
        { conversationId: "c_missing" as ConversationId, seq: 1 },
        { conversationId: cid, seq: 1 },
      ])
      expect((yield* marksOf(ann!.id, cid)).get(ben!.id)).toEqual([1, 0])
    }),
  )

  it.effect("a Bot is delivered when its computer is online, and has read when its turn starts", () =>
    Effect.gen(function* () {
      const { owner, bot, chat } = yield* botWorld()
      const seen = yield* listen(owner.id)
      const hello = yield* send(owner.id, chat.id, "hello")
      const botMarks = () => marksOf(owner.id, chat.id).pipe(Effect.map((m) => m.get(bot.id)))
      // Delivered by the time the send returns; read once the turn begins.
      expect((yield* botMarks())?.[0]).toBe(hello.seq)
      expect(yield* waitFor(botMarks(), (m) => m?.[1] === hello.seq)).toEqual([hello.seq, hello.seq])
      yield* flush
      expect(changes(seen).at(-1)).toMatchObject({ memberId: bot.id, deliveredSeq: hello.seq, readSeq: hello.seq })
    }),
  )

  it.effect("a Bot whose computer is offline is not delivered", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      yield* fake.drop
      yield* send(owner.id, chat.id, "anyone there?")
      yield* flush
      expect((yield* marksOf(owner.id, chat.id)).get(bot.id)).toEqual([0, 0])
    }),
  )
})
