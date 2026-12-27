import type { LiveEvent, Message, MessageReceipt } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  ackFor,
  chunks,
  firstUnread,
  latestReadFaces,
  mergeMarks,
  messageReceipt,
  needsOlder,
  newMessagesLabel,
  preloadTargets,
  readByLabel,
  receiptWords,
  withLoaded,
} from "./receipts.ts"
import { timeLabel } from "./select.ts"
import { emptyStore, type Store } from "./store.ts"

const ME = "p_me"
let n = 0
const msg = (over: Partial<Message>): Message =>
  ({
    id: `m${n++}`,
    conversationId: "c1",
    seq: 1,
    authorId: ME,
    kind: "text",
    threadRootId: null,
    alsoSentToRoom: false,
    deletedAt: null,
    ...over,
  }) as Message

const receipt = (memberId: string, deliveredSeq: number, readSeq: number) => ({ memberId, deliveredSeq, readSeq })

const storeWith = (kind: string, receipts: Array<ReturnType<typeof receipt>>, id = "c1"): Store =>
  ({
    ...emptyStore,
    me: { person: { id: ME } },
    conversations: {
      [id]: {
        conversation: { id, kind },
        members: { people: [], bots: [], guests: [], former: [] },
        lastReadSeq: 0,
        receipts,
      },
    },
  }) as unknown as Store

describe("messageReceipt", () => {
  it("a chat: sent, delivered, read as the other person's marks move", () => {
    const m = msg({ seq: 5 })
    assert.strictEqual(messageReceipt(storeWith("chat", [receipt("p_b", 4, 4)]), "c1", m), "sent")
    assert.strictEqual(messageReceipt(storeWith("chat", [receipt("p_b", 5, 3)]), "c1", m), "delivered")
    assert.strictEqual(messageReceipt(storeWith("chat", [receipt("p_b", 9, 5)]), "c1", m), "read")
  })
  it("a Group: one of three reading is delivered, all reading is read", () => {
    const m = msg({ seq: 5 })
    const some = [receipt("p_a", 5, 5), receipt("p_b", 5, 2), receipt("p_c", 6, 0)]
    assert.strictEqual(messageReceipt(storeWith("room", some), "c1", m), "delivered")
    const all = [receipt("p_a", 5, 5), receipt("p_b", 7, 6), receipt("p_c", 6, 5)]
    assert.strictEqual(messageReceipt(storeWith("room", all), "c1", m), "read")
  })
  it("a Bot chat counts the Bot like a person", () => {
    const m = msg({ seq: 2 })
    assert.strictEqual(messageReceipt(storeWith("bot-chat", [receipt("b_atlas", 2, 1)]), "c1", m), "delivered")
    assert.strictEqual(messageReceipt(storeWith("bot-chat", [receipt("b_atlas", 2, 2)]), "c1", m), "read")
  })
  it("a room ignores its Bots, which only read what they are asked", () => {
    const m = msg({ seq: 5 })
    const rs = [receipt("p_a", 5, 5), receipt("b_atlas", 0, 0)]
    assert.strictEqual(messageReceipt(storeWith("room", rs), "c1", m), "read")
  })
  it("no receipts loaded is sent", () => {
    assert.strictEqual(messageReceipt(storeWith("chat", []), "c1", msg({})), "sent")
  })
  it("null for others' messages, deleted ones, thread replies and non-text kinds", () => {
    const s = storeWith("chat", [receipt("p_b", 9, 9)])
    assert.isNull(messageReceipt(s, "c1", msg({ authorId: "p_b" as never })))
    assert.isNull(messageReceipt(s, "c1", msg({ deletedAt: 1 })))
    assert.isNull(messageReceipt(s, "c1", msg({ threadRootId: "m0" as never })))
    assert.isNull(messageReceipt(s, "c1", msg({ kind: "bot-reply" })))
    assert.strictEqual(messageReceipt(s, "c1", msg({ threadRootId: "m0" as never, alsoSentToRoom: true })), "read")
  })
})

describe("latestReadFaces", () => {
  const mine = [
    msg({ id: "m1" as never, seq: 1 }),
    msg({ id: "m2" as never, seq: 2 }),
    msg({ id: "m3" as never, seq: 3 }),
  ]
  const withMessages = (s: Store): Store => ({ ...s, messages: { c1: mine } })
  it("shows readers on my latest message anyone has read", () => {
    const rs = [receipt("p_a", 3, 2), receipt("p_b", 3, 2), receipt("p_d", 3, 2), receipt("p_e", 3, 0)]
    assert.deepStrictEqual(latestReadFaces(withMessages(storeWith("room", rs)), "c1"), {
      messageId: "m2",
      memberIds: ["p_a", "p_b", "p_d"],
      more: 0,
    })
  })
  it("caps at 3 faces and counts the rest", () => {
    const rs = [1, 2, 3, 4, 5].map((i) => receipt(`p_${i}`, 3, 3))
    assert.deepStrictEqual(latestReadFaces(withMessages(storeWith("room", rs)), "c1"), {
      messageId: "m3",
      memberIds: ["p_1", "p_2", "p_3"],
      more: 2,
    })
  })
  it("most recent readers first: the highest read mark leads", () => {
    const rs = [receipt("p_a", 3, 3), receipt("p_b", 9, 9)]
    assert.deepStrictEqual(latestReadFaces(withMessages(storeWith("room", rs)), "c1")?.memberIds, ["p_b", "p_a"])
  })
  it("null outside rooms and when nobody read", () => {
    assert.isNull(latestReadFaces(withMessages(storeWith("chat", [receipt("p_a", 3, 3)])), "c1"))
    assert.isNull(latestReadFaces(withMessages(storeWith("room", [receipt("p_a", 3, 0)])), "c1"))
    assert.isNull(latestReadFaces(storeWith("room", [receipt("p_a", 3, 3)]), "c1"))
  })
})

describe("firstUnread / needsOlder", () => {
  const list = [
    msg({ seq: 1, id: "a" as never, authorId: "p_b" as never }),
    msg({ seq: 2, id: "b" as never, authorId: "p_b" as never }),
    msg({ seq: 3, id: "c" as never }),
    msg({ seq: 4, id: "d" as never, authorId: "b_x" as never, kind: "bot-step" }),
    msg({ seq: 5, id: "e" as never, authorId: "p_b" as never }),
    msg({ seq: 6, id: "f" as never, authorId: "p_b" as never, threadRootId: "a" as never }),
    msg({ seq: 7, id: "g" as never, authorId: "p_c" as never }),
  ]
  it("is the first message after the read mark that isn't mine or a bot step, with the count of unread", () => {
    assert.deepStrictEqual(firstUnread(list, 2, ME), { messageId: "e", count: 2 })
    assert.deepStrictEqual(firstUnread(list, 0, ME), { messageId: "a", count: 4 })
  })
  it("null when everything is read", () => {
    assert.isNull(firstUnread(list, 7, ME))
    assert.isNull(firstUnread([list[2]!], 2, ME))
  })
  it("needs older pages while the oldest loaded message is past the read mark", () => {
    assert.isTrue(needsOlder([msg({ seq: 10 })], 3))
    assert.isFalse(needsOlder([msg({ seq: 4 })], 3))
    assert.isFalse(needsOlder([msg({ seq: 1 })], 0))
    assert.isFalse(needsOlder([], 3))
  })
})

describe("preloadTargets / ackFor", () => {
  const chat = (id: string, at: number, unread: boolean, seq = 3) => ({
    type: "conversation",
    conversation: { id, kind: "chat", createdAt: 0 },
    members: { people: [], bots: [], guests: [], former: [] },
    lastMessage: { seq, createdAt: at },
    unread,
    mentioned: false,
  })
  const group = (id: string, single: string | null, at: number, unreadRooms: number) => ({
    type: "group",
    group: { id },
    unreadRooms,
    mentioned: false,
    singleRoomConversationId: single,
    lastActivityAt: at,
  })
  const store = {
    ...emptyStore,
    me: { person: { id: ME } },
    home: [
      chat("c_old_unread", 1, true),
      chat("c_new", 90, false),
      group("g1", "c_g1", 80, 1),
      group("g2", null, 100, 3),
      chat("c_mid", 50, false),
      chat("c_loaded", 95, false),
    ],
    messages: { c_loaded: [msg({ seq: 3 })] },
  } as unknown as Store

  it("unread first, then newest by activity; deduped, multi-room Groups skipped, loaded ones refreshed", () => {
    assert.deepStrictEqual(preloadTargets(store, { unread: 20, newest: 2 }), [
      "c_g1",
      "c_old_unread",
      "c_loaded",
      "c_new",
    ])
    assert.deepStrictEqual(preloadTargets(store), ["c_g1", "c_old_unread", "c_loaded", "c_new", "c_mid"])
  })
  it("caps a long unread list: the newest 20 unread plus the top 10, never one per chat", () => {
    const many = {
      ...store,
      home: Array.from({ length: 300 }, (_, i) => chat(`c${i}`, 1000 - i, true)),
    } as unknown as Store
    const ids = preloadTargets(many)
    assert.lengthOf(ids, 20)
    assert.deepStrictEqual(
      ids,
      Array.from({ length: 20 }, (_, i) => `c${i}`),
    )
  })
  it("acks a main-flow message from someone else, nothing else", () => {
    const up = (message: Message): LiveEvent => ({ _tag: "MessageUpserted", message }) as LiveEvent
    assert.deepStrictEqual(ackFor(up(msg({ authorId: "p_b" as never, seq: 8 })), store), {
      conversationId: "c1",
      seq: 8,
    })
    assert.isNull(ackFor(up(msg({ seq: 8 })), store))
    assert.isNull(ackFor(up(msg({ authorId: "p_b" as never, threadRootId: "m0" as never })), store))
    assert.isNull(ackFor({ _tag: "Typing" } as unknown as LiveEvent, store))
  })
})

const rc = (memberId: string, state: MessageReceipt["state"], deliveredAt: number | null, readAt: number | null) =>
  ({ memberId, state, deliveredAt, readAt }) as MessageReceipt

describe("receiptWords / readByLabel", () => {
  const T = new Date(2026, 11, 17, 14, 2).getTime()
  const U = new Date(2026, 11, 17, 14, 1).getTime()
  it("one member's words: the time when kept, the state alone when it's past 48 h", () => {
    assert.strictEqual(receiptWords(rc("p_a", "read", U, T)), `Read ${timeLabel(T)}`)
    assert.strictEqual(receiptWords(rc("p_a", "read", null, null)), "Read")
    assert.strictEqual(receiptWords(rc("p_a", "delivered", U, null)), `Delivered ${timeLabel(U)}`)
    assert.strictEqual(receiptWords(rc("p_a", "delivered", null, null)), "Delivered")
    assert.strictEqual(receiptWords(rc("p_a", "sent", null, null)), "Not delivered")
  })
  it("a chat or Bot chat row says the other member's state, Sent when not delivered", () => {
    const m = msg({ seq: 4 })
    const chat = storeWith("chat", [receipt("p_s", 4, 4)])
    assert.strictEqual(readByLabel(chat, m, [rc("p_s", "read", U, T)]), `Read ${timeLabel(T)}`)
    assert.strictEqual(readByLabel(chat, m, [rc("p_s", "read", null, null)]), "Read")
    assert.strictEqual(readByLabel(chat, m, [rc("p_s", "delivered", U, null)]), `Delivered ${timeLabel(U)}`)
    assert.strictEqual(readByLabel(storeWith("bot-chat", []), m, [rc("b_a", "delivered", null, null)]), "Delivered")
    assert.strictEqual(readByLabel(chat, m, [rc("p_s", "sent", null, null)]), "Sent")
    assert.strictEqual(readByLabel(chat, m, []), "Sent")
    assert.strictEqual(readByLabel(chat, m, null), "Loading…")
  })
  it("a room counts readers from the store's marks, before the list loads", () => {
    const room = storeWith("room", [receipt("p_a", 5, 5), receipt("p_b", 5, 4), receipt("p_c", 5, 3)])
    assert.strictEqual(readByLabel(room, msg({ seq: 4 }), null), "2 read")
    assert.strictEqual(readByLabel(room, msg({ seq: 6 }), []), "0 read")
  })
})

describe("marks and loading", () => {
  it("mergeMarks keeps the highest seq per conversation", () => {
    assert.deepStrictEqual(
      mergeMarks([
        { conversationId: "a", seq: 2 },
        { conversationId: "b", seq: 5 },
        { conversationId: "a", seq: 7 },
        { conversationId: "a", seq: 3 },
      ]),
      [
        { conversationId: "a", seq: 7 },
        { conversationId: "b", seq: 5 },
      ],
    )
    assert.deepStrictEqual(mergeMarks([]), [])
  })
  it("chunks splits in order and loses nothing", () => {
    const xs = Array.from({ length: 205 }, (_, i) => i)
    assert.deepStrictEqual(
      chunks(xs).map((c) => c.length),
      [100, 100, 5],
    )
    assert.deepStrictEqual(chunks(xs).flat(), xs)
    assert.deepStrictEqual(chunks([]), [])
  })
  it("newMessagesLabel says how many", () => {
    assert.strictEqual(newMessagesLabel(1), "1 new message")
    assert.strictEqual(newMessagesLabel(14), "14 new messages")
  })
  it("withLoaded stores the view and the newest page, keeping older loaded pages below it", () => {
    const view = { lastReadSeq: 2 } as never
    const s = {
      ...emptyStore,
      messages: {
        c1: [msg({ id: "m1" as never, seq: 1, body: "hi" }), msg({ id: "m2" as never, seq: 2, body: "old" })],
      },
    }
    const next = withLoaded(s, "c1", view, [
      msg({ id: "m2" as never, seq: 2, body: "new" }),
      msg({ id: "m3" as never, seq: 3, body: "hi" }),
    ])
    assert.strictEqual(next.conversations["c1"], view)
    assert.deepStrictEqual(
      next.messages["c1"]!.map((m) => `${m.seq}${m.body}`),
      ["1hi", "2new", "3hi"],
    )
    assert.deepStrictEqual(withLoaded(emptyStore, "c2", view, []).messages["c2"], [])
  })
  it("withLoaded drops older pages the newest one doesn't reach: what is between would never load", () => {
    const at = (seq: number) => msg({ id: `m${seq}` as never, seq })
    const s = { ...emptyStore, messages: { c1: [at(1), at(2)] } }
    const seqs = (page: ReadonlyArray<Message>) =>
      withLoaded(s, "c1", {} as never, page).messages["c1"]!.map((m) => m.seq)
    assert.deepStrictEqual(seqs([at(9), at(10)]), [9, 10])
    assert.deepStrictEqual(seqs([at(2), at(3)]), [1, 2, 3])
  })
})
