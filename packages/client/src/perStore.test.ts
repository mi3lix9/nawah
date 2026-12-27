import { assert, describe, it } from "@effect/vitest"
import { contactIds } from "./contacts.ts"
import { perStore } from "./perStore.ts"
import { directory } from "./select.ts"
import { emptyStore } from "./store.ts"

describe("perStore", () => {
  it("works it out once for a store, and again for the next one", () => {
    let runs = 0
    const count = perStore((s) => (runs++, s.home.length))
    const next = { ...emptyStore }
    assert.deepStrictEqual([count(emptyStore), count(emptyStore), count(next)], [0, 0, 0])
    assert.strictEqual(runs, 2)
  })

  it("a row of a long list doesn't build the directory and the contacts again", () => {
    const store = { ...emptyStore }
    assert.strictEqual(directory(store), directory(store))
    assert.strictEqual(contactIds(store), contactIds(store))
    assert.notStrictEqual(directory({ ...store }), directory(store))
  })
})
