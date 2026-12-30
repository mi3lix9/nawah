import { it } from "@effect/vitest"
import { RECEIPT_TIMES_MS, type ConversationId, type LiveEvent, type MemberId, type PersonId } from "@nawah/contracts"
import { Clock, Effect, Exit } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { botWorld, fakeConnector, waitFor } from "../../test/bots.ts"
import { flush, groupWith, listen, person, send, TestApp } from "../../test/support.ts"
import { MessageService } from "../messages/MessageService.ts"
import { asMember } from "../util.ts"
import { ConversationService } from "./ConversationService.ts"
import { everyHour, pruneReceiptLog } from "./ReceiptPruner.ts"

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

  it.effect("a Bot is caught up on what it missed when its computer comes online", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      yield* fake.drop
      // A system notice starts no Bot turn (a turn would deliver and read it by itself).
      const missed = yield* (yield* MessageService).send({
        conversationId: chat.id,
        authorId: owner.id,
        body: "while you were away",
        clientId: null,
        threadRootId: null,
        alsoSentToRoom: false,
        kind: "system",
      })
      expect((yield* marksOf(owner.id, chat.id)).get(bot.id)).toEqual([0, 0])
      const seen = yield* listen(owner.id)
      yield* fakeConnector(fake.connectorId)
      yield* flush
      // Delivered, not read: a Bot reads when a turn starts.
      expect((yield* marksOf(owner.id, chat.id)).get(bot.id)).toEqual([missed.seq, 0])
      expect(changes(seen).at(-1)).toMatchObject({ memberId: bot.id, deliveredSeq: missed.seq, readSeq: 0 })
    }),
  )

  it.effect("messages.receipts: state comes from the marks, times only for the last 48 hours", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const messages = yield* MessageService
      const {
        people: [ann, ben, cy],
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cy"])
      const cid = room!.conversationId
      const old = yield* send(ann!.id, cid, "old")
      yield* conversations.markDelivered(ben!.id, [{ conversationId: cid, seq: 1 }])
      yield* conversations.markRead(cy!.id, cid, 1)
      const of = (id: typeof old.id) =>
        messages
          .receipts(ann!.id, id)
          .pipe(Effect.map((rs) => new Map(rs.map((r) => [r.memberId as string, r] as const))))
      const first = yield* of(old.id)
      expect(first.get(ben!.id)).toMatchObject({ state: "delivered", readAt: null })
      expect(first.get(ben!.id)!.deliveredAt).not.toBeNull()
      expect(first.get(cy!.id)).toMatchObject({ state: "read" })
      expect(first.get(cy!.id)!.readAt).not.toBeNull()

      // A message older than 48 hours: its log rows may be gone, so the state stays and the times go.
      // (Aging the message, not the TestClock: a clock jump fires every timer of the shared layer.)
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE messages SET created_at = created_at - ${RECEIPT_TIMES_MS + 3_600_000} WHERE id = ${old.id}`
      const later = yield* of(old.id)
      expect(later.get(ben!.id)).toEqual({ memberId: ben!.id, state: "delivered", deliveredAt: null, readAt: null })
      expect(later.get(cy!.id)).toEqual({ memberId: cy!.id, state: "read", deliveredAt: null, readAt: null })
      // A new message is inside the window again.
      const fresh = yield* send(ann!.id, cid, "fresh")
      yield* conversations.markRead(ben!.id, cid, fresh.seq)
      const now = yield* of(fresh.id)
      expect(now.get(ben!.id)).toMatchObject({ state: "read" })
      expect(now.get(ben!.id)!.readAt).not.toBeNull()
      expect(now.get(cy!.id)).toMatchObject({ state: "sent", deliveredAt: null, readAt: null })
    }),
  )

  it.effect("pruneReceiptLog deletes rows older than 48 hours in batches and keeps the rest", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const {
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const cid = room!.conversationId
      const t = yield* Clock.currentTimeMillis
      const rows = (at: number, n: number) =>
        Effect.forEach(
          Array.from({ length: n }, (_, i) => i + 1),
          (seq) =>
            sql`INSERT INTO receipt_log (conversation_id, member_id, kind, seq, at) VALUES (${cid}, 'p_prune', 'read', ${seq}, ${at})`,
        )
      yield* rows(t - RECEIPT_TIMES_MS - 1, 5)
      yield* sql`INSERT INTO receipt_log (conversation_id, member_id, kind, seq, at) VALUES (${cid}, 'p_prune', 'delivered', 1, ${t - RECEIPT_TIMES_MS})`
      yield* rows(t, 3)
      const left = () =>
        sql<{ n: number }>`SELECT count(*)::int AS n FROM receipt_log WHERE member_id = 'p_prune'`.pipe(
          Effect.map((r) => r[0]!.n),
        )
      expect(yield* left()).toBe(9)
      // Batches of 2: three rounds for the 5 old rows. The row exactly at the cutoff stays.
      yield* pruneReceiptLog(2)
      expect(yield* left()).toBe(4)
      const older = yield* sql<{
        n: number
      }>`SELECT count(*)::int AS n FROM receipt_log WHERE at < ${t - RECEIPT_TIMES_MS}`
      expect(older[0]!.n).toBe(0)
    }),
  )

  it.effect("markAllDelivered delivers every room of a Group at once and tells the authors", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const {
        people: [ann, ben],
        rooms: [r1, r2, r3],
      } = yield* groupWith(["ann", "ben"], ["general", "random", "dev"])
      const rooms = [r1!, r2!, r3!].map((r) => r.conversationId)
      for (const cid of rooms) yield* send(ann!.id, cid, "hi")
      yield* send(ann!.id, rooms[0]!, "again")
      const seenAnn = yield* listen(ann!.id)
      const seenBen = yield* listen(ben!.id)

      yield* conversations.markAllDelivered(ben!.id)
      yield* flush
      expect(yield* marksOf(ann!.id, rooms[0]!).pipe(Effect.map((m) => m.get(ben!.id)))).toEqual([2, 0])
      expect(yield* marksOf(ann!.id, rooms[1]!).pipe(Effect.map((m) => m.get(ben!.id)))).toEqual([1, 0])
      expect(yield* marksOf(ann!.id, rooms[2]!).pipe(Effect.map((m) => m.get(ben!.id)))).toEqual([1, 0])
      expect(
        changes(seenAnn)
          .map((r) => [r.memberId, r.deliveredSeq, r.readSeq])
          .sort(),
      ).toEqual(
        [
          [ben!.id, 2, 0],
          [ben!.id, 1, 0],
          [ben!.id, 1, 0],
        ].sort(),
      )
      expect(changes(seenBen)).toEqual([]) // not about me

      // Up to date: nothing moves, nothing is published, nothing is logged.
      const sql = yield* SqlClient.SqlClient
      const logged = () =>
        sql<{ n: number }>`SELECT count(*)::int AS n FROM receipt_log WHERE member_id = ${ben!.id}`.pipe(
          Effect.map((r) => r[0]!.n),
        )
      const before = yield* logged()
      expect(before).toBe(3)
      yield* conversations.markAllDelivered(ben!.id)
      yield* flush
      expect(changes(seenAnn)).toHaveLength(3)
      expect(yield* logged()).toBe(before)
    }),
  )

  it.effect("DENY: markAllDelivered never touches a conversation I'm not in", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        rooms: [mine],
      } = yield* groupWith(["ann", "ben"])
      const other = yield* groupWith(["cat", "dan"])
      const theirs = other.rooms[0]!.conversationId
      yield* send(ann!.id, mine!.conversationId, "ours")
      yield* send(other.people[0]!.id, theirs, "not for ben")
      const seen = yield* listen(other.people[0]!.id)
      const eve = yield* person("eve")

      yield* conversations.markAllDelivered(ben!.id)
      yield* conversations.markAllDelivered(eve.id)
      yield* flush
      const rows = yield* sql<{ memberId: string; deliveredSeq: number }>`
        SELECT member_id, last_delivered_seq AS delivered_seq FROM participants WHERE conversation_id = ${theirs}`
      expect(Object.fromEntries(rows.map((r) => [r.memberId, r.deliveredSeq]))).toEqual({
        [other.people[0]!.id]: 1, // the author's own send
        [other.people[1]!.id]: 0, // untouched
      })
      const logs = yield* sql<{ n: number }>`
        SELECT count(*)::int AS n FROM receipt_log WHERE member_id IN (${ben!.id}, ${eve.id}) AND conversation_id = ${theirs}`
      expect(logs[0]!.n).toBe(0)
      expect(changes(seen)).toEqual([])
      const ev = yield* sql<{ n: number }>`SELECT count(*)::int AS n FROM receipt_log WHERE member_id = ${eve.id}`
      expect(ev[0]!.n).toBe(0)
    }),
  )

  it.effect("two concurrent advances on one member end at the max; the log only moves forward", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const cid = room!.conversationId
      for (let i = 0; i < 20; i++) yield* send(ann!.id, cid, `m${i}`)
      const deliveredSeqs = [7, 3, 20, 12, 1, 15, 9, 18, 5, 11]
      // Numbers the rows as they are written; where they lie on disk (ctid) says nothing once there is a second page.
      yield* sql`ALTER TABLE receipt_log ADD COLUMN IF NOT EXISTS written bigserial`
      yield* Effect.forEach(deliveredSeqs, (s) => conversations.advance(ben!.id, cid, { deliveredSeq: s }), {
        concurrency: "unbounded",
        discard: true,
      })
      expect((yield* marksOf(ann!.id, cid)).get(ben!.id)).toEqual([20, 0])
      // Each row is a real step forward.
      const log = yield* sql<{ seq: number }>`
        SELECT seq FROM receipt_log WHERE conversation_id = ${cid} AND member_id = ${ben!.id} AND kind = 'delivered'
        ORDER BY written`
      const seqs = log.map((r) => r.seq)
      expect(seqs.at(-1)).toBe(20)
      expect(seqs).toEqual([...seqs].sort((a, b) => a - b))
      expect(new Set(seqs).size).toBe(seqs.length)
    }),
  )

  it.effect("only the newest 1000 covered messages are searched for authors to tell", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben, cy],
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cy"])
      const cid = room!.conversationId
      // 1200 messages: the oldest is ann's, the rest are ben's.
      yield* sql`UPDATE conversations SET last_seq = 1200, last_main_seq = 1200 WHERE id = ${cid}`
      yield* sql`
        INSERT INTO messages (id, conversation_id, seq, author_id, kind, body, created_at)
        SELECT 'm_bulk_' || s, ${cid}, s, CASE WHEN s = 1 THEN ${ann!.id} ELSE ${ben!.id} END, 'text', 'x', s
        FROM generate_series(1, 1200) s`
      const seenAnn = yield* listen(ann!.id)
      const seenBen = yield* listen(ben!.id)
      yield* conversations.markDelivered(cy!.id, [{ conversationId: cid, seq: 1200 }])
      yield* flush
      expect(changes(seenBen)).toHaveLength(1)
      expect(changes(seenAnn)).toEqual([]) // her message is older than the newest 1000
      expect((yield* marksOf(ann!.id, cid)).get(cy!.id)).toEqual([1200, 0]) // the mark itself is exact
    }),
  )

  it.effect("the sender's own marks move inside the send transaction: when they can't, nothing is stored", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const cid = room!.conversationId
      yield* sql.unsafe(`
        CREATE OR REPLACE FUNCTION nawah_test_refuse_read() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'read mark refused'; END $$`)
      yield* sql.unsafe(`
        CREATE TRIGGER nawah_test_refuse_read BEFORE UPDATE OF last_read_seq ON participants
        FOR EACH ROW WHEN (NEW.member_id = '${ann!.id}' AND NEW.last_read_seq > OLD.last_read_seq)
        EXECUTE FUNCTION nawah_test_refuse_read()`)
      const exit = yield* Effect.exit(
        messages.send({
          conversationId: cid,
          authorId: ann!.id,
          body: "never stored",
          clientId: null,
          threadRootId: null,
          alsoSentToRoom: false,
        }),
      ).pipe(Effect.ensuring(sql.unsafe(`DROP TRIGGER nawah_test_refuse_read ON participants`).pipe(Effect.orDie)))
      expect(Exit.isFailure(exit)).toBe(true)
      const [{ stored, lastSeq }] = (yield* sql<{ stored: number; lastSeq: number }>`
        SELECT (SELECT count(*) FROM messages WHERE conversation_id = ${cid})::int AS stored,
               (SELECT last_seq FROM conversations WHERE id = ${cid}) AS last_seq`) as [
        { stored: number; lastSeq: number },
      ]
      expect({ stored, lastSeq }).toEqual({ stored: 0, lastSeq: 0 })
    }),
  )
})

// Its own TestClock: a jump of hours in the shared layer would fire the pool's and the cluster's timers.
it.effect("the pruning loop runs a round each hour and survives a failing one", () =>
  Effect.gen(function* () {
    let rounds = 0
    yield* everyHour(Effect.suspend(() => (++rounds === 2 ? Effect.die("boom") : Effect.void))).pipe(Effect.forkScoped)
    yield* flush
    expect(rounds).toBe(1) // at once
    yield* TestClock.adjust("1 hours")
    yield* flush
    expect(rounds).toBe(2) // the one that fails
    yield* TestClock.adjust("30 minutes")
    yield* flush
    expect(rounds).toBe(2)
    yield* TestClock.adjust("30 minutes")
    yield* flush
    expect(rounds).toBe(3)
  }),
)
