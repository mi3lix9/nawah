import { assert, describe, it } from "@effect/vitest"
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
