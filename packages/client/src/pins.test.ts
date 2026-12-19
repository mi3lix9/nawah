import type { Message, PinnedMessage } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { FakeDb } from "./fake/db.ts"
import { applyLive } from "./live.ts"
import {
  canPin,
  canUnpinAll,
  isMessagePinned,
  nextPinIndex,
  pinAction,
  pinChoice,
  pinnable,
  flowPinsOf,
  withPins,
} from "./pins.ts"
import { pinNoticeExcerpt } from "./select.ts"
import { emptyStore, type Store } from "./store.ts"

const T0 = 1_760_000_000_000

/** A store with Nawah Team and Book Club loaded and the conversations of `ids` loaded. */
const loaded = (db: FakeDb, ...ids: ReadonlyArray<string>): Store => ({
  ...emptyStore,
  me: { person: db.people.get("p_ali")!, status: db.status.get("p_ali")! },
  groups: { g_team: db.groupInfo("g_team"), g_book: db.groupInfo("g_book") },
  conversations: Object.fromEntries(ids.map((id) => [id, db.conversationInfo(id)])),
})
const roomOf = (db: FakeDb, groupId: string, name: string) =>
  db.groupInfo(groupId).rooms.find((r) => r.room.name === name)!.room.conversationId as string
const chatOf = (db: FakeDb, kind: "chat" | "bot-chat") =>
  [...db.conversations.values()].find((c) => c.kind === kind)!.id

const pinOf = (message: Message, onlyForMe = false): PinnedMessage => ({
  message,
  pinnedAt: T0,
  pinnedBy: "p_ali" as PinnedMessage["pinnedBy"],
  onlyForMe,
})

describe("pins", () => {
  it("pinnable mirrors Forward: no approvals, steps, pages, notices, requests, deleted or streaming messages", () => {
    const db = new FakeDb(() => T0)
    const m = db.messages.get(roomOf(db, "g_team", "general"))!.find((x) => x.kind === "text")!
    assert.isTrue(pinnable(m))
    assert.isTrue(pinnable({ ...m, kind: "bot-reply" }))
    for (const kind of ["approval", "bot-step", "bot-html", "system", "bot-request"] as const)
      assert.isFalse(pinnable({ ...m, kind }))
    assert.isFalse(pinnable({ ...m, deletedAt: T0 }))
    assert.isFalse(pinnable({ ...m, streaming: true }))
  })

  it("canPin: always in a Chat or Bot chat; PinMessages in a room", () => {
    const db = new FakeDb(() => T0)
    const general = roomOf(db, "g_team", "general")
    const books = roomOf(db, "g_book", "books")
    const chat = chatOf(db, "chat")
    const bot = chatOf(db, "bot-chat")
    const store = loaded(db, general, books, chat, bot)
    assert.isTrue(canPin(store, chat))
    assert.isTrue(canPin(store, bot))
    assert.isTrue(canPin(store, general), "the owner holds every flag")
    assert.isFalse(canPin(store, books), "PinMessages isn't in @everyone")
    assert.strictEqual(pinChoice(store, general), "notify")
    assert.strictEqual(pinChoice(store, chat), "both")
    assert.strictEqual(pinChoice(store, bot), null)
  })

  it("pinAction and canUnpinAll: a personal pin can always be taken back", () => {
    const db = new FakeDb(() => T0)
    const books = roomOf(db, "g_book", "books")
    const m = db.messages.get(books)![0]!
    let store = loaded(db, books)
    assert.isNull(pinAction(store, m))
    store = withPins(store, books, null, [pinOf(m)])
    assert.isTrue(isMessagePinned(store, m))
    assert.isNull(pinAction(store, m), "a shared pin needs the right")
    assert.isFalse(canUnpinAll(store, books, null))
    store = withPins(store, books, null, [pinOf(m, true)])
    assert.strictEqual(pinAction(store, m), "unpin")
    assert.isTrue(canUnpinAll(store, books, null))
  })

  it("live: a pinned message's edit reaches the pin, and deleting it drops the pin", () => {
    const db = new FakeDb(() => T0)
    const general = roomOf(db, "g_team", "general")
    const m = db.messages.get(general)!.find((x) => x.kind === "text")!
    const other = db.messages.get(general)!.filter((x) => x.kind === "text")[1]!
    let store = withPins(loaded(db, general), general, null, [pinOf(m), pinOf(other)])
    const ctx = { openConversationId: general }
    store = applyLive(store, { _tag: "MessageUpserted", message: { ...m, body: "edited", editedAt: T0 } }, ctx)
    assert.strictEqual(flowPinsOf(store, general, null)![0]!.message.body, "edited")
    store = applyLive(store, { _tag: "MessageUpserted", message: { ...m, body: "", deletedAt: T0 } }, ctx)
    assert.deepStrictEqual(
      flowPinsOf(store, general, null)!.map((p) => p.message.id),
      [other.id],
    )
    // PinsChanged leaves the store as is: the session fetches the flow again.
    const same = applyLive(store, { _tag: "PinsChanged", conversationId: m.conversationId, threadRootId: null }, ctx)
    assert.strictEqual(same, store)
  })

  it("a thread's pins live apart from the main flow's", () => {
    const db = new FakeDb(() => T0)
    const general = roomOf(db, "g_team", "general")
    const reply = db.messages.get(general)!.find((x) => x.threadRootId !== null)!
    const store = withPins(loaded(db, general), general, reply.threadRootId, [pinOf(reply)])
    assert.isTrue(isMessagePinned(store, reply))
    assert.isUndefined(flowPinsOf(store, general, null))
  })

  it("the capsule steps to the next older pin and wraps", () => {
    assert.strictEqual(nextPinIndex(3, 0), 1)
    assert.strictEqual(nextPinIndex(3, 2), 0)
    assert.strictEqual(nextPinIndex(0, 0), 0)
  })

  it("a pin notice previews as its excerpt, any other message as nothing", () => {
    const body = JSON.stringify({ type: "pinned", actor: "p_ali", message: "m_1", excerpt: "Ship it" })
    assert.strictEqual(pinNoticeExcerpt({ kind: "system", ref: "group-event", body }), "Ship it")
    assert.isNull(pinNoticeExcerpt({ kind: "text", ref: null, body }))
    assert.isNull(pinNoticeExcerpt({ kind: "system", ref: "group-event", body: "{" }))
  })
})
