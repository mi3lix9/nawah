import type { Message } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  canDeleteAll,
  copyText,
  forwardTargets,
  lastEditable,
  oldestFirst,
  reactedWith,
  selectable,
  toggleId,
} from "./selection.ts"
import { emptyStore, type Store } from "./store.ts"

const msg = (over: Partial<Record<keyof Message, unknown>>): Message =>
  ({
    id: "m1",
    conversationId: "c1",
    seq: 1,
    authorId: "p_me",
    kind: "text",
    body: "hi",
    deletedAt: null,
    createdAt: 0,
    ...over,
  }) as Message

const store = (role: "owner" | "admin" | "member" | null): Store =>
  ({
    ...emptyStore,
    me: { person: { id: "p_me" } },
    conversations: { c1: { conversation: { groupId: role ? "g1" : null } } },
    groups: role ? { g1: { me: { role } } } : {},
  }) as unknown as Store

describe("selectable", () => {
  it("text and Bot replies only, never deleted", () => {
    assert.isTrue(selectable(msg({})))
    assert.isTrue(selectable(msg({ kind: "bot-reply" })))
    assert.isFalse(selectable(msg({ deletedAt: 5 })))
    assert.isFalse(selectable(msg({ kind: "bot-reply", streaming: true })))
    for (const kind of ["approval", "bot-step", "bot-html", "system"] as const)
      assert.isFalse(selectable(msg({ kind })))
  })
})

describe("canDeleteAll", () => {
  const mine = msg({})
  const theirs = msg({ id: "m2", authorId: "p_ben" })
  it("a member deletes only their own", () => {
    assert.isTrue(canDeleteAll(store("member"), [mine]))
    assert.isFalse(canDeleteAll(store("member"), [mine, theirs]))
    assert.isFalse(canDeleteAll(store(null), [theirs]))
  })
  it("a Group owner or admin deletes anyone's", () => {
    assert.isTrue(canDeleteAll(store("owner"), [mine, theirs]))
    assert.isTrue(canDeleteAll(store("admin"), [theirs]))
  })
  it("nothing selected deletes nothing", () => {
    assert.isFalse(canDeleteAll(store("owner"), []))
  })
})

describe("copyText", () => {
  it("oldest first, each with its author and time", () => {
    const name = (id: string) => (id === "p_me" ? "Ali" : "Ben")
    const time = (t: number) => `t${t}`
    const out = copyText(
      [msg({ id: "b", seq: 2, authorId: "p_ben", body: "yo", createdAt: 2 }), msg({ createdAt: 1 })],
      name,
      time,
    )
    assert.strictEqual(out, "Ali, t1:\nhi\n\nBen, t2:\nyo")
  })
})

describe("toggleId and oldestFirst", () => {
  it("adds in tap order, removes, and the last one out ends selection", () => {
    assert.deepStrictEqual(toggleId(["a"], "b"), ["a", "b"])
    assert.deepStrictEqual(toggleId(["a", "b"], "a"), ["b"])
    assert.isNull(toggleId(["a"], "a"))
  })
  it("orders by seq", () => {
    assert.deepStrictEqual(
      oldestFirst([msg({ id: "b", seq: 2 }), msg({ id: "a", seq: 1 })]).map((m) => m.id),
      ["a", "b"],
    )
  })
})

describe("forwardTargets", () => {
  const person = { person: { id: "p_sara", displayName: "Sara Haddad" } }
  const chatRow = (id: string, kind = "chat") => ({
    type: "conversation",
    conversation: { id, kind, groupId: null, roomId: null, title: null, createdAt: 0 },
    members: {
      people: [person],
      bots: kind === "bot-chat" ? [{ bot: { id: "b_atlas", displayName: "Atlas" } }] : [],
    },
  })
  const groupRow = (id: string, name: string, single: string | null) => ({
    type: "group",
    group: { id, name },
    singleRoomConversationId: single,
  })
  const room = (conversationId: string, name: string, position: number, kind = "chat", send = true) => ({
    room: { conversationId, name, sectionId: null, position, icon: null, kind },
    myPermissions: send ? ["ViewRoom", "SendMessages"] : ["ViewRoom"],
  })
  const store = {
    ...emptyStore,
    home: [
      chatRow("c_sara"),
      chatRow("c_bot", "bot-chat"),
      groupRow("g1", "Team", null),
      groupRow("g2", "Family", "c_fam"),
    ],
    groups: {
      g1: {
        group: { id: "g1", name: "Team" },
        sections: [],
        rooms: [
          room("c_dev", "dev", 2),
          room("c_gen", "general", 1),
          room("c_ask", "ask", 3, "forum"),
          room("c_news", "news", 4, "announcements", false),
        ],
      },
    },
  } as unknown as Store
  it("lists my Chats (Bot chats too), each Room in sidebar order, a one-room Group by its name; no forum or locked room", () => {
    assert.deepStrictEqual(
      forwardTargets(store, "").map((x) => [x.conversationId, x.title, x.sub, x.memberId]),
      [
        ["c_sara", "Sara Haddad", null, "p_sara"],
        ["c_bot", "Atlas", null, "b_atlas"],
        ["c_gen", "general", "Team", null],
        ["c_dev", "dev", "Team", null],
        ["c_fam", "Family", null, null],
      ],
    )
  })
  it("searches title and Group name, any case", () => {
    assert.deepStrictEqual(
      forwardTargets(store, "TEAM").map((x) => x.conversationId),
      ["c_gen", "c_dev"],
    )
    assert.deepStrictEqual(
      forwardTargets(store, "sar").map((x) => x.conversationId),
      ["c_sara"],
    )
  })
})

describe("lastEditable", () => {
  const flow = [
    msg({ id: "a", seq: 1, threadRootId: null }),
    msg({ id: "b", seq: 2, threadRootId: null, authorId: "p_ben" }),
    msg({ id: "c", seq: 3, threadRootId: null, deletedAt: 9 }),
    msg({ id: "d", seq: 4, threadRootId: "a" }),
    msg({ id: "e", seq: 5, threadRootId: null, kind: "bot-reply" }),
  ]
  const s = { ...store(null), messages: { c1: flow }, threads: { a: [msg({ id: "r1", seq: 6, threadRootId: "a" })] } }

  it("my newest undeleted text in the main flow, not a thread's reply", () => {
    assert.strictEqual(lastEditable(s, "c1", null)?.id, "a")
  })
  it("in a thread, its replies", () => {
    assert.strictEqual(lastEditable(s, "c1", "a")?.id, "r1")
  })
  it("not one whose delete still waits for Undo: the one before it", () => {
    const two = { ...s, messages: { c1: [...flow, msg({ id: "f", seq: 7, threadRootId: null })] } }
    assert.strictEqual(lastEditable(two, "c1", null)?.id, "f")
    assert.strictEqual(lastEditable(two, "c1", null, ["f"])?.id, "a")
  })
  it("none: null", () => {
    assert.isNull(lastEditable(s, "c2", null))
  })
})

describe("reactedWith", () => {
  const m = msg({
    reactions: [
      { emoji: "👍", memberIds: ["p_me"] },
      { emoji: "🔥", memberIds: ["p_ben"] },
    ],
  })
  it("only my own reactions", () => {
    assert.isTrue(reactedWith(store(null), m, "👍"))
    assert.isFalse(reactedWith(store(null), m, "🔥"))
    assert.isFalse(reactedWith(store(null), m, "🎉"))
  })
})
