import { assert, describe, it } from "@effect/vitest"
import { afterEach, beforeEach, vi } from "vitest"
import { RECEIPT_TIMES_MS, type LiveEvent } from "@nawah/contracts"
import { FakeDb, FakeError } from "./db.ts"

const refuses = (f: () => unknown, tag: FakeError["tag"], message?: RegExp) => {
  try {
    f()
  } catch (e) {
    assert.instanceOf(e, FakeError)
    assert.strictEqual((e as FakeError).tag, tag)
    if (message) assert.match((e as FakeError).message, message)
    return
  }
  assert.fail(`expected ${tag}`)
}

/** The fake refuses what the server refuses (E7), so e2e can reach refused paths. */
describe("FakeDb refusals", () => {
  const db = () => new FakeDb(() => 1_760_000_000_000)

  it("admin-only Group actions refuse a plain member", () => {
    const d = db()
    refuses(() => d.requireRole("g_book", true), "Forbidden", /Only admins/)
    assert.strictEqual(d.requireRole("g_book", false).role, "member")
    assert.strictEqual(d.requireRole("g_team", true).role, "owner")
  })

  it("edit, delete and react need the conversation; deleted messages can't be edited or reacted to", () => {
    const d = db()
    const general = d.groupInfo("g_team").rooms.find((r) => r.room.name === "general")!.room.conversationId
    const mine = d.send({
      conversationId: general,
      body: "hi",
      clientId: "c1",
      threadRootId: null,
      alsoSentToRoom: false,
    })
    d.delete(mine.id)
    refuses(() => d.edit(mine.id, "again"), "Invalid", /deleted/)
    refuses(() => d.reactTo(mine.id, "👍", true), "Invalid", /deleted/)

    const book = d.groupInfo("g_book").rooms[0]!.room.conversationId
    const theirs = d.list(book, null, 100).at(-1)!
    refuses(() => d.edit(theirs.id, "x"), "Forbidden", /Only the author/)
    refuses(() => d.delete(theirs.id), "Forbidden", /author or a Group admin/)
  })

  it("thread replies can't nest or cross conversations", () => {
    const d = db()
    const rooms = d.groupInfo("g_team").rooms
    const a = rooms[0]!.room.conversationId
    const b = rooms[1]!.room.conversationId
    const root = d.send({ conversationId: a, body: "root", clientId: "r", threadRootId: null, alsoSentToRoom: false })
    const reply = d.send({
      conversationId: a,
      body: "re",
      clientId: "re",
      threadRootId: root.id,
      alsoSentToRoom: false,
    })
    refuses(
      () => d.send({ conversationId: a, body: "x", clientId: "n", threadRootId: reply.id, alsoSentToRoom: false }),
      "Invalid",
      /nested/,
    )
    refuses(
      () => d.send({ conversationId: b, body: "x", clientId: "x", threadRootId: root.id, alsoSentToRoom: false }),
      "NotFound",
    )
  })

  it("approvals are the Bot owner's only", () => {
    const d = db()
    refuses(() => d.approval("a_reviewer"), "Forbidden")
    assert.isFalse(d.pendingApprovals().some((a) => a.id === "a_reviewer"))
    assert.strictEqual(d.approval("a_atlas_old").state, "allowed")
  })
})

/** Groups replace group chats: people join at create; owner/admin edit name and photo. */
describe("FakeDb Groups", () => {
  const db = (opts?: { photoBucket?: boolean }) => new FakeDb(() => 1_760_000_000_000, opts)
  const photo = { contentType: "image/jpeg" as const, data: "AAAA" }

  it("has no group chats, and the seeded trip is a one-room Group where everyone is admin", () => {
    const d = db()
    assert.isFalse([...d.conversations.values()].some((c) => (c.kind as string) === "group-chat"))
    const trip = d.homeRows().find((r) => r.type === "group" && r.group.name.startsWith("Weekend trip"))
    assert.ok(trip?.type === "group" && trip.singleRoomConversationId)
    assert.isTrue(d.groupInfo(trip.group.id).members.every((m) => m.role !== "member"))
  })

  it("create adds memberIds to the Group and its first room", () => {
    const d = db()
    const { group, room } = d.createGroup("Trip", "general", ["p_hussein", "p_omar"])
    assert.deepStrictEqual(
      d.groupInfo(group.id).members.map((m) => [m.memberId, m.role]),
      [
        ["p_ali", "owner"],
        ["p_hussein", "member"],
        ["p_omar", "member"],
      ],
    )
    assert.includeMembers(
      d.conversationInfo(room.conversationId).members.people.map((p) => p.person.id),
      ["p_ali", "p_hussein", "p_omar"],
    )
    assert.isNull(group.photoUpdatedAt)
  })

  it("update renames for an admin and refuses a member", () => {
    const d = db()
    const events: Array<string> = []
    d.listen((e) => events.push(e._tag))
    assert.strictEqual(d.updateGroup("g_team", "Team").name, "Team")
    assert.include(events, "GroupChanged")
    refuses(() => d.updateGroup("g_book", "Mine now"), "Forbidden", /Only admins/)
    assert.strictEqual(d.groups.get("g_book")!.name, "Book Club")
  })

  it("setPhoto stores and removes a photo; photo is members only", () => {
    const d = db()
    const g = d.setGroupPhoto("g_team", photo)
    assert.isNumber(g.photoUpdatedAt)
    assert.deepStrictEqual(d.groupPhoto("g_team"), photo)
    assert.isNull(d.setGroupPhoto("g_team", null).photoUpdatedAt)
    refuses(() => d.groupPhoto("g_team"), "NotFound")
    refuses(() => d.setGroupPhoto("g_book", photo), "Forbidden")
    d.members.splice(
      d.members.findIndex((m) => m.groupId === "g_book" && m.memberId === "p_ali"),
      1,
    )
    refuses(() => d.groupPhoto("g_book"), "Forbidden")
  })

  it("without a photo bucket, setPhoto is Invalid with the bucket message", () => {
    const d = db({ photoBucket: false })
    refuses(() => d.setGroupPhoto("g_team", photo), "Invalid", /Group photos need a bucket \(S3_\*\)/)
  })
})

/** Owner decision, mirrored from the server: a Bot never posts in the main flow. */
describe("FakeDb Bot turns answer in a thread", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const db = () => new FakeDb(() => 1_760_000_000_000)
  const botChat = (d: FakeDb) =>
    d.homeRows().flatMap((r) => (r.type === "conversation" && r.conversation.kind === "bot-chat" ? [r] : []))[0]!
      .conversation.id
  const ask = (d: FakeDb, conversationId: string, body: string, threadRootId: string | null = null) =>
    d.send({ conversationId, body, clientId: body, threadRootId, alsoSentToRoom: false })

  it("in a Bot chat, the reply, steps and approval card share the trigger's thread", () => {
    const d = db()
    const c = botChat(d)
    const q = ask(d, c, "why does checkout flake?")
    vi.runAllTimers()
    const kinds = d.thread(q.id).replies.map((m) => m.kind)
    assert.includeMembers(kinds, ["bot-reply", "bot-step", "approval"])
    assert.deepStrictEqual(d.list(c, null, 100).at(-1)?.id, q.id, "nothing new in the main flow but my message")
    assert.isTrue(d.list(c, null, 100).every((m) => m.threadRootId === null))
    assert.strictEqual(d.find(q.id)?.replyCount, 2, "reply and approval count; steps don't")
  })

  it("a message written in a thread gets its answer in that same thread", () => {
    const d = db()
    const c = botChat(d)
    const q = ask(d, c, "first")
    vi.runAllTimers()
    ask(d, c, "and then?", q.id)
    vi.runAllTimers()
    assert.strictEqual(d.thread(q.id).replies.filter((m) => m.kind === "bot-reply").length, 2)
  })

  it("in a room, a message that mentions a Bot gets its answer in a thread", () => {
    const d = db()
    const rel = d.groupInfo("g_team").rooms.find((r) => r.room.name === "releases")!.room.conversationId
    const q = ask(d, rel, "@atlas check the release notes")
    vi.runAllTimers()
    assert.isTrue(d.thread(q.id).replies.some((m) => m.kind === "bot-reply"))
    assert.isFalse(d.list(rel, null, 100).some((m) => m.kind === "bot-reply" && m.createdAt >= q.createdAt))
  })
})

describe("FakeDb receipts", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const setup = () => {
    let t = 1_760_000_000_000
    const d = new FakeDb(() => t)
    const chat = d
      .homeRows()
      .flatMap((r) => (r.type === "conversation" && r.conversation.kind === "chat" ? [r] : []))[0]!
    const other = chat.members.people[0]!.person.id as string
    const events: Array<LiveEvent> = []
    d.listen((e) => events.push(e))
    const send = (body: string) =>
      d.send({ conversationId: chat.conversation.id, body, clientId: body, threadRootId: null, alsoSentToRoom: false })
    return {
      d,
      c: chat.conversation.id as string,
      other,
      events,
      send,
      tick: (ms: number) => ((t += ms), vi.advanceTimersByTime(ms)),
    }
  }

  it("conversations.get lists every other member's marks, never mine", () => {
    const { d, c, other } = setup()
    const rs = d.conversationInfo(c).receipts
    assert.deepStrictEqual(
      rs.map((r) => r.memberId),
      [other],
    )
    assert.isTrue(rs[0]!.deliveredSeq >= rs[0]!.readSeq)
  })

  it("the other person gets my message, then reads it, and ReceiptChanged says so", () => {
    const { d, c, other, events, send, tick } = setup()
    const m = send("are you there")
    tick(500)
    assert.strictEqual(d.conversationInfo(c).receipts[0]!.deliveredSeq, m.seq)
    assert.isBelow(d.conversationInfo(c).receipts[0]!.readSeq, m.seq)
    tick(2000)
    assert.strictEqual(d.conversationInfo(c).receipts[0]!.readSeq, m.seq)
    const changed = events.flatMap((e) => (e._tag === "ReceiptChanged" ? [e.receipt] : []))
    assert.strictEqual(changed.at(-1)?.memberId, other)
    assert.strictEqual(changed.at(-1)?.readSeq, m.seq)
  })

  it("messages.receipts gives each member's times, to the author only", () => {
    const { d, other, send, tick } = setup()
    const m = send("hello")
    assert.deepStrictEqual(d.messageReceipts(m.id), [
      { memberId: other as never, state: "sent", deliveredAt: null, readAt: null },
    ])
    tick(2000)
    const [r] = d.messageReceipts(m.id)
    assert.strictEqual(r!.state, "read")
    assert.isNumber(r!.deliveredAt)
    assert.isNumber(r!.readAt)
    const theirs = d
      .list(d.conversationInfo(m.conversationId).conversation.id, null, 100)
      .find((x) => x.authorId === other)!
    refuses(() => d.messageReceipts(theirs.id), "Forbidden")
  })

  it("after 48 h the state stays but the times are gone", () => {
    const { d, send, tick } = setup()
    const m = send("old news")
    tick(2000)
    tick(RECEIPT_TIMES_MS)
    const [r] = d.messageReceipts(m.id)
    assert.strictEqual(r!.state, "read")
    assert.isNull(r!.deliveredAt)
    assert.isNull(r!.readAt)
  })

  it("markAllDelivered marks every conversation I'm in up to its newest seq, rooms included", () => {
    const { d, c, send } = setup()
    const m = send("hi")
    d.markAllDelivered()
    assert.strictEqual(d.delivered.get(c)!.get(d.meId), m.seq)
    const room = d.groupInfo("g_team").rooms[1]!.room.conversationId
    assert.strictEqual(d.delivered.get(room)?.get(d.meId), d.list(room, null, 100).at(-1)?.seq ?? 0)
  })

  it("markDelivered keeps my mark and never moves it back", () => {
    const { d, c } = setup()
    d.markDelivered([{ conversationId: c, seq: 7 }])
    d.markDelivered([{ conversationId: c, seq: 3 }])
    assert.strictEqual(d.delivered.get(c)!.get(d.meId), 7)
  })
})
