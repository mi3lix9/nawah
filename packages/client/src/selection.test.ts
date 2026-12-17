import type { Message } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { canDeleteAll, copyText, selectable } from "./selection.ts"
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
