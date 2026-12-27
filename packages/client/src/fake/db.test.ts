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

  it("removeMember refuses a plain member, the owner, and an admin removing an admin", () => {
    const d = db()
    refuses(() => d.removeMember("g_book", "p_hassan"), "Forbidden", /Only admins/)
    refuses(() => d.removeMember("g_team", "p_ali"), "Invalid", /owner/)
    refuses(() => d.removeMember("g_trip", "p_zahraa"), "Forbidden", /Only the owner/)
    refuses(() => d.removeMember("g_team", "p_nobody"), "NotFound")
  })

  it("removeMember drops the member from the Group and its rooms and tells members", () => {
    const d = db()
    const events: Array<LiveEvent> = []
    d.listen((e) => events.push(e))
    d.removeMember("g_team", "p_hussein")
    assert.isFalse(d.groupInfo("g_team").members.some((m) => m.memberId === "p_hussein"))
    const general = d.groupInfo("g_team").rooms.find((r) => r.room.name === "general")!.room.conversationId
    assert.isFalse(d.conversationInfo(general).members.people.some((p) => p.person.id === "p_hussein"))
    assert.isTrue(events.some((e) => e._tag === "MemberChanged" && e.removed && e.member.memberId === "p_hussein"))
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

  it("threads: list open and closed, unread, close/reopen/delete; a plain member can't close someone else's thread", () => {
    const d = db()
    const general = d.groupInfo("g_team").rooms.find((r) => r.room.name === "general")!.room.conversationId
    const open = d.threadsIn(general, false, false, null, 100)
    assert.isTrue(open.length > 3)
    assert.isTrue(open.every((t) => t.root.threadClosedAt === null && t.root.lastReplyAt !== null))
    const closed = d.threadsIn(general, true, false, null, 100)
    assert.deepStrictEqual(
      closed.map((t) => t.root.threadTitle),
      ["Standup time"],
    )
    // Pages follow the cursor.
    const [first, ...rest] = open
    const next = d.threadsIn(general, false, false, { lastReplyAt: first!.root.lastReplyAt!, id: first!.root.id }, 100)
    assert.deepStrictEqual(
      next.map((t) => t.root.id),
      rest.map((t) => t.root.id),
    )

    const target = open.find((t) => t.unread)!
    d.markThreadRead(target.root.id)
    assert.isFalse(d.threadsIn(general, false, false, null, 100).find((t) => t.root.id === target.root.id)!.unread)

    // Ali owns the Team: he may close Omar's thread; a reply of his reopens it.
    const omars = open.find((t) => t.root.authorId === "p_omar")!
    assert.isNotNull(d.setThreadClosed(omars.root.id, true).threadClosedAt)
    d.send({
      conversationId: general,
      body: "reopen",
      clientId: "t1",
      threadRootId: omars.root.id,
      alsoSentToRoom: false,
    })
    assert.isNull(d.find(omars.root.id)!.threadClosedAt)

    const events: Array<LiveEvent> = []
    d.listen((e) => events.push(e))
    d.deleteThread(omars.root.id)
    assert.isFalse(d.threadsIn(general, false, false, null, 100).some((t) => t.root.id === omars.root.id))
    assert.isTrue(events.some((e) => e._tag === "ThreadDeleted" && e.rootMessageId === omars.root.id))
    assert.strictEqual(d.thread(omars.root.id).replies.length, 0)
    refuses(() => d.deleteThread(omars.root.id), "Invalid", /Not a thread/)
  })

  it("a Thread's replies come a page at a time, the newest first", () => {
    const db = new FakeDb(() => 10_000_000_000)
    const root = [...db.messages.values()].flat().find((x) => x.replyCount > 0)!
    for (let i = 0; i < 130; i++)
      db.insertMessage({ conversationId: root.conversationId, authorId: "p_ali", body: `r${i}`, threadRootId: root.id })
    const last = db.thread(root.id, null, 100).replies
    assert.strictEqual(last.length, 100)
    assert.strictEqual(last.at(-1)!.body, "r129")
    const before = db.thread(root.id, last[0]!.seq, 100).replies
    assert.strictEqual(before.at(-1)!.body, "r29")
    assert.strictEqual(before.length, db.find(root.id)!.replyCount - 100)
  })

  it("threads: replying or being mentioned follows a thread; I can stop following; only followed ones list as mine", () => {
    const d = db()
    d.delay = 0
    const general = d.groupInfo("g_team").rooms.find((r) => r.room.name === "general")!.room.conversationId
    const root = d.send({
      conversationId: general,
      body: "root",
      clientId: "f0",
      threadRootId: null,
      alsoSentToRoom: false,
    })
    const mine = () => d.threadsIn(general, false, true, null, 100).map((t) => t.root.id)
    assert.notInclude(mine(), root.id)
    d.send({ conversationId: general, body: "first", clientId: "f1", threadRootId: root.id, alsoSentToRoom: false })
    assert.include(mine(), root.id)
    const events: Array<LiveEvent> = []
    d.listen((e) => events.push(e))
    d.subscribeThread(root.id, false)
    assert.notInclude(mine(), root.id)
    assert.isFalse(d.threadsIn(general, false, false, null, 100).find((t) => t.root.id === root.id)!.subscribed)
    assert.isTrue(events.some((e) => e._tag === "ThreadSubscribed" && !e.subscribed && e.rootMessageId === root.id))
    // Posting again follows it again, like Discord.
    d.send({ conversationId: general, body: "again", clientId: "f2", threadRootId: root.id, alsoSentToRoom: false })
    assert.include(mine(), root.id)

    // Book Club: Ali is a plain member. Replying to Zahraa's message makes it a thread he didn't start.
    const book = d.groupInfo("g_book").rooms[0]!.room.conversationId
    const hers = d.list(book, null, 50).find((m) => m.authorId !== "p_ali")!
    d.send({ conversationId: book, body: "me too", clientId: "t2", threadRootId: hers.id, alsoSentToRoom: false })
    refuses(() => d.setThreadClosed(hers.id, true), "Forbidden", /started the thread/)
    refuses(() => d.deleteThread(hers.id), "Forbidden", /started the thread/)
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

/** People set their own photo; a Bot's owner sets the Bot's. */
describe("FakeDb account photos", () => {
  const db = (opts?: { photoBucket?: boolean }) => new FakeDb(() => 1_760_000_000_000, opts)
  const photo = { contentType: "image/jpeg" as const, data: "AAAA" }

  it("me.setPhoto stores and removes my photo", () => {
    const d = db()
    assert.isNumber(d.setMyPhoto(photo).photoUpdatedAt)
    assert.deepStrictEqual(d.accountPhoto(d.meId), photo)
    assert.isNull(d.setMyPhoto(null).photoUpdatedAt)
    refuses(() => d.accountPhoto(d.meId), "NotFound")
  })

  it("bots.setPhoto is the owner's only", () => {
    const d = db()
    assert.isNumber(d.setBotPhoto("b_atlas", photo).photoUpdatedAt)
    assert.deepStrictEqual(d.accountPhoto("b_atlas"), photo)
    refuses(() => d.setBotPhoto("b_reviewer", photo), "Forbidden")
    refuses(() => d.accountPhoto("b_reviewer"), "NotFound")
  })

  it("a new photo takes a Bot's avatar's place; an avatar is shown over the photo, which stays", () => {
    const d = db()
    const avatar = d.bots.get("b_atlas")!.avatar
    assert.isNotNull(avatar)
    assert.isNull(d.setBotPhoto("b_atlas", photo).avatar)
    const drawn = d.updateBot("b_atlas", { avatar })
    assert.deepStrictEqual(drawn.avatar, avatar)
    assert.isNumber(drawn.photoUpdatedAt)
  })

  it("without a photo bucket, both are Invalid", () => {
    const d = db({ photoBucket: false })
    refuses(() => d.setMyPhoto(photo), "Invalid", /Photos need a bucket/)
    refuses(() => d.setBotPhoto("b_atlas", photo), "Invalid", /Photos need a bucket/)
  })
})

describe("FakeDb profile and sessions", () => {
  const db = (opts?: { photoBucket?: boolean }) => new FakeDb(() => 1_760_000_000_000, opts)
  const photo = { contentType: "image/png" as const, data: "AAAA" }

  it("update and setPhoto change me and emit PersonChanged", () => {
    const d = db()
    const seen: Array<string> = []
    d.listen((e) => e._tag === "PersonChanged" && seen.push(e.person.displayName))
    assert.strictEqual(d.updateProfile("Ali B.").displayName, "Ali B.")
    assert.isNumber(d.setMyPhoto(photo).photoUpdatedAt)
    assert.isNull(d.setMyPhoto(null).photoUpdatedAt)
    assert.deepStrictEqual(seen, ["Ali B.", "Ali B.", "Ali B."])
  })

  it("updateProfile changes my handle; one another person or a Bot has is a Conflict", () => {
    const d = db()
    const me = d.people.get(d.meId)!
    assert.strictEqual(d.updateProfile("Ali", me.handle).handle, me.handle)
    assert.strictEqual(d.updateProfile("Ali", "ali_new").handle, "ali_new")
    const other = [...d.people.values()].find((p) => p.id !== d.meId)!
    const bot = [...d.bots.values()][0]!
    assert.throws(() => d.updateProfile("Ali", other.handle), /taken/)
    assert.throws(() => d.updateProfile("Ali", bot.handle), /taken/)
    assert.strictEqual(d.people.get(d.meId)!.handle, "ali_new")
  })

  it("updateProfile refuses a handle the server's pattern refuses", () => {
    const d = db()
    for (const bad of ["ab", "Ali", "a b c", "x".repeat(31)])
      refuses(() => d.updateProfile("Ali", bad), "Invalid", /handle/)
  })

  it("changePassword refuses a wrong current password; revoking an unknown session is NotFound", () => {
    const d = db()
    refuses(() => d.changePassword("nope", "new password"), "Invalid", /Wrong password/)
    d.changePassword("password", "new password")
    assert.strictEqual(d.password, "new password")
    assert.deepStrictEqual(
      d.sessions.map((s) => s.current),
      [true],
    )
    refuses(() => d.revokeSession("ses_nope"), "NotFound")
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

  it("asked for a page, the turn shows an HTML page; a reply to it quotes the title, not the HTML", () => {
    const d = db()
    const c = botChat(d)
    const q = ask(d, c, "show me the report as a page")
    vi.runAllTimers()
    const page = d.thread(q.id).replies.find((m) => m.kind === "bot-html")!
    assert.strictEqual(page.ref, "Test report")
    assert.match(page.body, /^<!doctype html>/)
    const r = d.send({
      conversationId: c,
      body: "nice",
      clientId: "r",
      threadRootId: q.id,
      alsoSentToRoom: false,
      replyToId: page.id,
    })
    assert.strictEqual(r.replyTo?.excerpt, "📄 Test report")
    assert.strictEqual(d.searchMessages(c, "test report", 10)[0]?.id, page.id)
  })

  it("deleting a thread is refused while a Bot works in it; searching needs 2 characters once trimmed", () => {
    const d = db()
    const c = botChat(d)
    const q = ask(d, c, "why does checkout flake?")
    vi.advanceTimersByTime(250)
    refuses(() => d.deleteThread(q.id), "Invalid", /still working/)
    refuses(() => d.searchMessages(c, "   ", 10), "Invalid", /2 characters/)
    refuses(() => d.searchMessages(c, " a ", 10), "Invalid", /2 characters/)
    for (const t of d.turns.values()) d.stop(t.id)
    vi.runAllTimers()
    d.deleteThread(q.id)
  })

  it("a single-mode Bot chat answers in the main flow; New conversation adds a divider, never while it works", () => {
    const d = db()
    const c = botChat(d)
    const botId = d.conversations.get(c)!.botId!
    d.updateBot(botId, { chatMode: "single" })
    const q = ask(d, c, "hello")
    refuses(() => d.newConversation(c), "Invalid", /still working/)
    vi.runAllTimers()
    const flow = d.list(c, null, 100)
    assert.isTrue(
      flow.some((m) => m.kind === "bot-reply" && m.threadRootId === null),
      "the reply is in the flow",
    )
    assert.strictEqual(d.find(q.id)?.replyCount, 0, "no thread")
    // It waits on an approval: stop it, then start over.
    for (const t of d.turns.values()) d.stop(t.id)
    d.newConversation(c)
    assert.deepInclude(d.list(c, null, 100).at(-1), { kind: "system", ref: "new-conversation" })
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

  it("asked to ask, the Bot keeps a to-do list, asks a question and goes on once the owner answers", () => {
    const d = db()
    const c = botChat(d)
    const events: Array<string> = []
    d.listen((e) => events.push(e._tag))
    const q = ask(d, c, "ask me something")
    vi.advanceTimersByTime(5000)
    assert.include(events, "BotTodos")
    const a = d.pendingApprovals().find((x) => x.questions !== null)!
    assert.isAbove(a.questions!.length, 0)
    refuses(() => d.answer(a.id, { nope: "x" }), "Invalid")
    refuses(() => d.decide(a.id, "allow-once"), "Invalid")
    const answers = Object.fromEntries(
      a.questions!.map((x) => {
        const first = x.options[0]!.value ?? x.options[0]!.label
        return [x.id, x.multiSelect ? [first] : first]
      }),
    )
    const done = d.answer(a.id, answers)
    assert.strictEqual(done.state, "allowed")
    assert.deepStrictEqual(done.answers, answers)
    vi.runAllTimers()
    const reply = d.thread(q.id).replies.find((m) => m.kind === "bot-reply")!
    assert.isFalse(reply.streaming)
    assert.isAbove(reply.body.length, 0)
  })

  it("new Bots keep their permission mode and model", () => {
    const d = db()
    const models = d.models("k_laptop")
    assert.isTrue(
      models.some((m) => !m.runtimeModes.includes("auto")),
      "one provider has no Auto",
    )
    const bot = d.createBot({
      connectorId: "k_laptop",
      t3ProjectId: "t3p_nawah",
      handle: "scout",
      displayName: "Scout",
      replyIn: "mention",
      runtimeMode: "approval-required",
      model: models[0]!.selection,
    })
    assert.strictEqual(bot.runtimeMode, "approval-required")
    assert.deepStrictEqual(bot.model, models[0]!.selection)
    const next = d.updateBot(bot.id, { runtimeMode: "full-access", model: null })
    assert.strictEqual(next.runtimeMode, "full-access")
    assert.isNull(next.model)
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

/** specs/v0/reply-to.md: a reply quotes one message in the same conversation and flow. */
describe("FakeDb reply to a message", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const db = () => new FakeDb(() => 1_760_000_000_000)
  const setup = () => {
    const d = db()
    const rooms = d.groupInfo("g_team").rooms
    const a = rooms[0]!.room.conversationId
    const b = rooms[1]!.room.conversationId
    let n = 0
    const send = (conversationId: string, o: { threadRootId?: string | null; replyToId?: string | null } = {}) =>
      d.send({
        conversationId,
        body: `msg ${++n}`,
        clientId: `client-${n}`,
        threadRootId: o.threadRootId ?? null,
        alsoSentToRoom: false,
        replyToId: o.replyToId ?? null,
      })
    return { d, a, b, send }
  }

  it("quotes the message with its author and excerpt", () => {
    const { d, a, send } = setup()
    const q = send(a)
    const r = send(a, { replyToId: q.id })
    assert.deepStrictEqual(r.replyTo, { id: q.id, authorId: q.authorId, excerpt: q.body, deleted: false })
    assert.deepStrictEqual(d.list(a, null, 100).at(-1)?.replyTo?.id, q.id)
    assert.isNull(q.replyTo)
  })

  it("refuses a missing message or one in another conversation", () => {
    const { a, b, send } = setup()
    const other = send(b)
    refuses(() => send(a, { replyToId: "m_nope" }), "NotFound")
    refuses(() => send(a, { replyToId: other.id }), "NotFound")
  })

  it("stays in its flow: the main flow can't quote a thread reply, a thread can't quote the main flow", () => {
    const { d, a, send } = setup()
    const root = send(a)
    const inThread = send(a, { threadRootId: root.id })
    const elsewhere = send(a)
    refuses(() => send(a, { replyToId: inThread.id }), "Invalid", /only reply to a message here/)
    refuses(() => send(a, { threadRootId: root.id, replyToId: elsewhere.id }), "Invalid", /only reply/)
    assert.strictEqual(send(a, { threadRootId: root.id, replyToId: root.id }).replyTo?.id, root.id)
    assert.strictEqual(send(a, { threadRootId: root.id, replyToId: inThread.id }).replyTo?.id, inThread.id)
    const shared = d.send({
      conversationId: a,
      body: "also in room",
      clientId: "shared-1",
      threadRootId: root.id,
      alsoSentToRoom: true,
    })
    assert.strictEqual(send(a, { replyToId: shared.id }).replyTo?.id, shared.id, "also sent to the room")
  })

  it("refuses a deleted message", () => {
    const { d, a, send } = setup()
    const q = send(a)
    d.delete(q.id)
    refuses(() => send(a, { replyToId: q.id }), "Invalid", /deleted/)
  })

  it("is read fresh: an edit shows, a later delete keeps the quote with no excerpt", () => {
    const { d, a, send } = setup()
    const q = send(a)
    const r = send(a, { replyToId: q.id })
    const seen: Array<string | undefined> = []
    d.listen((e) => e._tag === "MessageUpserted" && e.message.id === r.id && seen.push(e.message.replyTo?.excerpt))
    d.edit(q.id, "x".repeat(300))
    assert.strictEqual(d.list(a, null, 100).find((m) => m.id === r.id)?.replyTo?.excerpt, "x".repeat(200))
    d.delete(q.id)
    assert.deepStrictEqual(d.list(a, null, 100).find((m) => m.id === r.id)?.replyTo, {
      id: q.id,
      authorId: q.authorId,
      excerpt: "",
      deleted: true,
    })
    assert.deepStrictEqual(seen, ["x".repeat(200), ""], "live clients get both changes")
  })

  it("an answer quoting me puts one reply item in my Inbox", () => {
    const { d, send } = setup()
    const chat = d.openChat("p_hussein").id
    const theirs = d.list(chat, null, 100).findLast((m) => m.authorId !== d.meId)
    const mine = send(chat, theirs ? { replyToId: theirs.id } : {})
    const before = d.inbox.length
    vi.runAllTimers()
    const answer = d.list(chat, null, 100).at(-1)!
    assert.strictEqual(answer.replyTo?.id, mine.id, "the simulated answer quotes mine")
    assert.deepStrictEqual(
      d.inbox.slice(0, d.inbox.length - before).map((i) => [i.kind, i.messageId]),
      [["reply", answer.id]],
    )
  })
})

describe("FakeDb forward (SPEC decision 13)", () => {
  const setup = () => {
    const d = new FakeDb(() => 1_760_000_000_000)
    const rooms = d.groupInfo("g_team").rooms
    const a = rooms[0]!.room.conversationId
    const b = rooms[1]!.room.conversationId
    const one = d.send({
      conversationId: a,
      body: "first",
      clientId: "client-f1",
      threadRootId: null,
      alsoSentToRoom: false,
    })
    const two = d.send({
      conversationId: a,
      body: "second",
      clientId: "client-f2",
      threadRootId: null,
      alsoSentToRoom: false,
    })
    return { d, a, b, one, two }
  }

  it("copies in order into the target, labelled with the first author", () => {
    const { d, b, one, two } = setup()
    const out = d.forward({
      messageIds: [one.id, two.id],
      toConversationId: b,
      hideSender: false,
      clientId: "fwd-0001",
    })
    assert.deepStrictEqual(
      out.map((m) => [m.body, m.forwardedFrom]),
      [
        ["first", one.authorId],
        ["second", two.authorId],
      ],
    )
    assert.deepStrictEqual(
      d
        .list(b, null, 100)
        .slice(-2)
        .map((m) => m.id),
      out.map((m) => m.id),
    )
    const again = d.forward({ messageIds: [out[0]!.id], toConversationId: b, hideSender: false, clientId: "fwd-0002" })
    assert.strictEqual(again[0]!.forwardedFrom, one.authorId)
  })

  it("hides the sender, and a resend with the same key returns the first copies", () => {
    const { d, a, b, one } = setup()
    const input = { messageIds: [one.id], toConversationId: b, hideSender: true, clientId: "fwd-0003" }
    const out = d.forward(input)
    assert.isNull(out[0]!.forwardedFrom)
    assert.deepStrictEqual(
      d.forward(input).map((m) => m.id),
      out.map((m) => m.id),
    )
  })

  it("refuses a deleted message or an unknown target", () => {
    const { d, b, one } = setup()
    refuses(
      () => d.forward({ messageIds: [one.id], toConversationId: "c_nope", hideSender: false, clientId: "fwd-0004" }),
      "NotFound",
    )
    d.delete(one.id)
    refuses(
      () => d.forward({ messageIds: [one.id], toConversationId: b, hideSender: false, clientId: "fwd-0005" }),
      "Invalid",
    )
  })
})
