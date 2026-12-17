import { assert, describe, it } from "@effect/vitest"
import { afterEach, beforeEach, vi } from "vitest"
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

describe("FakeDb profile and sessions", () => {
  const db = (opts?: { photoBucket?: boolean }) => new FakeDb(() => 1_760_000_000_000, opts)
  const photo = { contentType: "image/png" as const, data: "AAAA" }

  it("update and setPhoto change me, emit PersonChanged, and the photo reads back until removed", () => {
    const d = db()
    const seen: Array<string> = []
    d.listen((e) => e._tag === "PersonChanged" && seen.push(e.person.displayName))
    assert.strictEqual(d.updateProfile("Ali B.").displayName, "Ali B.")
    assert.isNumber(d.setMyPhoto(photo).photoUpdatedAt)
    assert.deepStrictEqual(d.personPhoto("p_ali"), photo)
    assert.isNull(d.setMyPhoto(null).photoUpdatedAt)
    refuses(() => d.personPhoto("p_ali"), "NotFound")
    assert.deepStrictEqual(seen, ["Ali B.", "Ali B.", "Ali B."])
  })

  it("without a photo bucket, setPhoto is Invalid", () => {
    refuses(() => db({ photoBucket: false }).setMyPhoto(photo), "Invalid", /Profile photos need a bucket/)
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
