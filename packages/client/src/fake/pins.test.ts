import { assert, describe, it } from "@effect/vitest"
import { GROUP_EVENT_REF, MAX_PINS, type LiveEvent } from "@nawah/contracts"
import { FakeDb, FakeError } from "./db.ts"

const T0 = 1_760_000_000_000
const db = () => new FakeDb(() => T0)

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

const room = (d: FakeDb, groupId: string, name: string) =>
  d.groupInfo(groupId).rooms.find((r) => r.room.name === name)!.room.conversationId as string
const chatWith = (d: FakeDb, personId: string) =>
  [...d.conversations.values()].find(
    (c) => c.kind === "chat" && d.participants.get(c.id)?.has(personId) && d.participants.get(c.id)?.has(d.meId),
  )!.id as string
const say = (d: FakeDb, conversationId: string, body = "hello", threadRootId: string | null = null) =>
  d.send({ conversationId, body, clientId: `c_${body}_${Math.random()}`, threadRootId, alsoSentToRoom: false })
const events = (d: FakeDb) => {
  const all: Array<LiveEvent> = []
  d.listen((e) => all.push(e))
  return all
}

describe("FakeDb pins", () => {
  it("seeds three pins in #general, newest first, and one in the Atlas thread", () => {
    const d = db()
    const general = room(d, "g_team", "general")
    const pins = d.pinned(general, null)
    assert.strictEqual(pins.length, 3)
    assert.match(pins[0]!.message.body, /^Release checklist/)
    assert.isTrue(pins.every((p, i) => i === 0 || pins[i - 1]!.pinnedAt >= p.pinnedAt))
    const atlas = [...d.conversations.values()].find((c) => c.kind === "bot-chat")!.id
    const reply = d.messages.get(atlas)!.find((m) => m.kind === "bot-reply")!
    assert.deepStrictEqual(
      d.pinned(atlas, reply.threadRootId).map((p) => p.message.id),
      [reply.id],
    )
    assert.deepStrictEqual(d.pinned(atlas, null), [])
  })

  it("a shared pin posts a pinned notice in its flow and republishes the message with its pinnedAt; unpinning posts nothing", () => {
    const d = db()
    const general = room(d, "g_team", "general")
    const m = say(d, general, "Pin me")
    const seen = events(d)
    const pins = d.pin(m.id, true, true, true)
    assert.strictEqual(pins[0]!.message.id, m.id)
    assert.isFalse(pins[0]!.onlyForMe)
    const notice = d.messages.get(general)!.at(-1)!
    assert.strictEqual(notice.kind, "system")
    assert.strictEqual(notice.ref, GROUP_EVENT_REF)
    assert.deepInclude(JSON.parse(notice.body), { type: "pinned", actor: "p_ali", message: m.id, excerpt: "Pin me" })
    assert.isTrue(
      seen.some((e) => e._tag === "MessageUpserted" && e.message.id === m.id && e.message.pinnedAt !== null),
    )
    assert.strictEqual(d.read(m).pinnedBy, "p_ali")
    // Pinning again does nothing.
    const count = d.messages.get(general)!.length
    d.pin(m.id, true, true, true)
    assert.strictEqual(d.messages.get(general)!.length, count)
    d.pin(m.id, false, true, false)
    assert.isFalse(d.pinned(general, null).some((p) => p.message.id === m.id))
    assert.isNull(d.read(m).pinnedAt)
    assert.strictEqual(d.messages.get(general)!.length, count)
  })

  it("a thread has its own pins, apart from the main flow", () => {
    const d = db()
    const general = room(d, "g_team", "general")
    const root = say(d, general, "Root")
    const reply = say(d, general, "In the thread", root.id)
    d.pin(reply.id, true, true, false)
    assert.deepStrictEqual(
      d.pinned(general, root.id).map((p) => p.message.id),
      [reply.id],
    )
    assert.isFalse(d.pinned(general, null).some((p) => p.message.id === reply.id))
  })

  it("for me only works in a Chat alone, and posts no notice", () => {
    const d = db()
    const chat = chatWith(d, "p_hussein")
    const m = say(d, chat, "Just for me")
    const count = d.messages.get(chat)!.length
    const pins = d.pin(m.id, true, false, false)
    assert.isTrue(pins.find((p) => p.message.id === m.id)!.onlyForMe)
    assert.isNull(d.read(m).pinnedAt, "a pin for me only never shows on the message")
    assert.strictEqual(d.messages.get(chat)!.length, count)
    const general = room(d, "g_team", "general")
    refuses(() => d.pin(say(d, general).id, true, false, false), "Invalid", /Chat/)
  })

  it("a room needs PinMessages; a plain member of Book Club is refused", () => {
    const d = db()
    const books = room(d, "g_book", "books")
    const m = d.messages.get(books)![0]!
    refuses(() => d.pin(m.id, true, true, false), "Forbidden")
  })

  it("approvals, notices and deleted messages can't be pinned; deleting a pinned message unpins it", () => {
    const d = db()
    const rel = room(d, "g_team", "releases")
    const approval = d.messages.get(rel)!.find((m) => m.kind === "approval")!
    refuses(() => d.pin(approval.id, true, true, false), "Invalid", /can't be pinned/)
    const general = room(d, "g_team", "general")
    const m = say(d, general, "Short-lived")
    d.pin(m.id, true, true, false)
    const seen = events(d)
    d.delete(m.id)
    assert.isFalse(d.pinned(general, null).some((p) => p.message.id === m.id))
    const last = seen.filter((e) => e._tag === "MessageUpserted" && e.message.id === m.id).at(-1)
    assert.isTrue(last?._tag === "MessageUpserted" && last.message.deletedAt !== null && last.message.pinnedAt === null)
  })

  it("stops at MAX_PINS shared pins in a flow", () => {
    const d = db()
    const chat = chatWith(d, "p_mama")
    for (let i = 0; i < MAX_PINS; i++) d.pin(say(d, chat, `m${i}`).id, true, true, false)
    refuses(() => d.pin(say(d, chat, "one more").id, true, true, false), "Invalid", /at most/)
  })

  it("unpinAll removes shared pins with the right and my own ones", () => {
    const d = db()
    const chat = chatWith(d, "p_hussein")
    d.pin(say(d, chat, "a").id, true, true, false)
    d.pin(say(d, chat, "b").id, true, false, false)
    assert.strictEqual(d.pinned(chat, null).length, 2)
    d.unpinAll(chat, null)
    assert.deepStrictEqual(d.pinned(chat, null), [])
  })
})
