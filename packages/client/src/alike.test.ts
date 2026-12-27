import { assert, describe, it } from "@effect/vitest"
import type { Message } from "@nawah/contracts"
import { alike, kept } from "./alike.ts"
import { withLoaded } from "./receipts.ts"
import { emptyStore } from "./store.ts"

describe("alike", () => {
  it("compares lists and objects by what is in them", () => {
    assert.isTrue(alike({ a: [1, { b: null }] }, { a: [1, { b: null }] }))
    assert.isFalse(alike({ a: [1, 2] }, { a: [2, 1] }))
    assert.isFalse(alike({ a: 1 }, { a: 1, b: undefined }))
    assert.isFalse(alike([], {}))
    assert.isFalse(alike({ may: new Set(["React"]) }, { may: new Set(["React"]) }))
  })
  it("keeps the one from before when the new one says the same", () => {
    const before = { a: 1 }
    assert.strictEqual(kept(before, { a: 1 }), before)
    assert.deepStrictEqual(kept(before, { a: 2 }), { a: 2 })
  })
})

describe("withLoaded, a page that was here already", () => {
  const say = (seq: number, body = "") => ({ id: `m${seq}`, seq, body, reactions: [] }) as unknown as Message
  const view = () => ({ conversation: { id: "c" }, members: {}, lastReadSeq: 1, receipts: [] }) as never
  it("leaves the store as it is when nothing has happened", () => {
    const store = withLoaded(emptyStore, "c", view(), [say(1), say(2)])
    assert.strictEqual(withLoaded(store, "c", view(), [say(1), say(2)]), store)
    // A chat without messages is loaded all the same.
    assert.deepStrictEqual(withLoaded(emptyStore, "d", view(), []).messages["d"], [])
  })
  it("changes only the message that is another", () => {
    const store = withLoaded(emptyStore, "c", view(), [say(1), say(2)])
    const next = withLoaded(store, "c", view(), [say(1), say(2, "edited"), say(3)])
    assert.strictEqual(next.conversations, store.conversations)
    assert.strictEqual(next.messages["c"]![0], store.messages["c"]![0])
    assert.deepStrictEqual(
      next.messages["c"]!.map((m) => m.body),
      ["", "edited", ""],
    )
  })
})
