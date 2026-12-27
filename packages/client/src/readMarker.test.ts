import { assert, describe, it } from "@effect/vitest"
import type { Message } from "@nawah/contracts"
import { FakeDb } from "./fake/db.ts"
import { applyLive, markConversationRead } from "./live.ts"
import { makeReadMarker, streamingKey } from "./readMarker.ts"
import { emptyStore, type Store } from "./store.ts"

const reply = (id: string, streaming: boolean, body = "") => ({ id, streaming, body }) as unknown as Message
const seen = { visible: true, unread: false }
const hidden = { visible: false, unread: false }

/** Opened, with its first mark sent. */
const opened = (messages: ReadonlyArray<Message>) => {
  const mark = makeReadMarker()
  assert.isTrue(mark({ ...seen, messages }))
  return mark
}

describe("makeReadMarker: a Bot's reply", () => {
  it("is marked again once when it finishes, not as it is written", () => {
    const mark = opened([reply("a", true)])
    assert.isFalse(mark({ ...seen, messages: [reply("a", true, "Hel")] }))
    assert.isFalse(mark({ ...seen, messages: [reply("a", true, "Hello")] }))
    assert.isTrue(mark({ ...seen, messages: [reply("a", false, "Hello.")] }))
    assert.isFalse(mark({ ...seen, messages: [reply("a", false, "Hello.")] }))
  })
  it("each reply counts by itself", () => {
    const mark = opened([reply("a", true), reply("b", true)])
    assert.isTrue(mark({ ...seen, messages: [reply("a", false), reply("b", true)] }))
    assert.isTrue(mark({ ...seen, messages: [reply("a", false), reply("b", false)] }))
    assert.isFalse(mark({ ...seen, messages: [reply("a", false), reply("b", false)] }))
  })
  it("one that was finished all along, or an older page of them, needs nothing", () => {
    const mark = opened([reply("b", false)])
    assert.isFalse(mark({ ...seen, messages: [reply("a", false), reply("b", false)] }))
  })
  it("the key moves when a reply starts or finishes, not with its text", () => {
    assert.strictEqual(streamingKey([reply("a", true, "x")]), streamingKey([reply("a", true, "xy")]))
    assert.notStrictEqual(streamingKey([reply("a", true)]), streamingKey([reply("a", false)]))
  })
})

describe("makeReadMarker: hidden and visible", () => {
  it("hidden: nothing is marked, whatever arrives; visible again: one mark", () => {
    const mark = opened([])
    assert.isFalse(mark({ messages: [reply("a", false)], visible: false, unread: true }))
    assert.isFalse(mark({ messages: [reply("a", false)], visible: false, unread: true }))
    assert.isTrue(mark({ messages: [reply("a", false)], visible: true, unread: true }))
    assert.isFalse(mark({ ...seen, messages: [reply("a", false)] }))
  })
  it("a reply that finished while hidden is marked on return, once", () => {
    const mark = opened([reply("a", true)])
    assert.isFalse(mark({ ...hidden, messages: [reply("a", false)] }))
    assert.isTrue(mark({ ...seen, messages: [reply("a", false)] }))
    assert.isFalse(mark({ ...seen, messages: [reply("a", false)] }))
  })
  it("opened in a background tab: the first mark waits until it is seen", () => {
    const mark = makeReadMarker()
    assert.isFalse(mark({ messages: [], visible: false, unread: true }))
    assert.isTrue(mark({ ...seen, messages: [] }))
  })
})

describe("makeReadMarker with the fake server", () => {
  it("a whole Bot turn in a thread: many updates, one mark when it finishes", async () => {
    const db = new FakeDb()
    db.delay = 0.02
    const room = [...db.rooms.values()].find((r) => r.groupId === "g_team" && r.name === "general")!.conversationId
    let store: Store = { ...emptyStore, me: db.personWithStatus(db.meId) }
    let rootId = ""
    let mark: ReturnType<typeof makeReadMarker> | undefined
    let [updates, marks] = [0, 0]
    db.listen((e) => {
      store = applyLive(store, e, { openConversationId: room })
      const messages = store.threads[rootId]
      if (!mark || !messages || e._tag !== "MessageUpserted" || e.message.kind !== "bot-reply") return
      updates++
      if (mark({ ...seen, messages })) marks++
    })
    const asked = db.send({
      conversationId: room,
      body: "@atlas hello",
      clientId: "client-0001",
      threadRootId: null,
      alsoSentToRoom: false,
    })
    rootId = asked.id
    store = { ...store, threads: { [rootId]: db.thread(rootId).replies } }
    mark = opened(store.threads[rootId]!)
    assert.notStrictEqual(streamingKey(store.threads[rootId]!), "")
    for (let i = 0; i < 100 && streamingKey(store.threads[rootId]!) !== ""; i++) {
      // Whatever the turn asks for is allowed, so it can finish.
      for (const a of db.pendingApprovals().filter((x) => x.conversationId === room && x.questions === null))
        db.decide(a.id, "allow-once")
      await new Promise((r) => setTimeout(r, 20))
    }
    assert.strictEqual(streamingKey(store.threads[rootId]!), "")
    assert.isAbove(updates, 3)
    assert.strictEqual(marks, 1)
  })
})

describe("markConversationRead", () => {
  it("leaves the store as it is when all of it is read already", () => {
    const conversation = { id: "c", kind: "chat", groupId: null }
    const row = { type: "conversation", conversation, unread: true, mentioned: false, lastMessage: null }
    const store = {
      ...emptyStore,
      home: [row],
      conversations: { c: { conversation, members: {}, lastReadSeq: 2, receipts: [] } },
      messages: { c: [] },
    } as unknown as Store
    const read = markConversationRead(store, "c", 5)
    assert.strictEqual(read.conversations["c"]!.lastReadSeq, 5)
    assert.isFalse((read.home[0] as { unread: boolean }).unread)
    assert.strictEqual(markConversationRead(read, "c", 5), read)
    assert.strictEqual(markConversationRead(read, "c", 3), read)
    // Unread again, by itself: that is something to change.
    const again = { ...read, home: store.home }
    assert.notStrictEqual(markConversationRead(again, "c", 5), again)
  })
})
