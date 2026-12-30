import { WORKSPACE_RULES } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { FakeDb } from "./db.ts"

const workspace = (over: object = {}, options: object = {}) =>
  new FakeDb(Date.now, { rules: { ...WORKSPACE_RULES, createGroups: "everyone", ...over }, ...options })

describe("the other Groups of a fake workspace", () => {
  it("are listed for its admins, the main one and the ones I'm not in told apart", () => {
    const db = workspace()
    const names = db.company.list().map((g) => g.group.name)
    assert.include(names, "HR")
    assert.notInclude(names, db.groups.get(db.myServer().homeGroupId!)!.name)
    assert.throws(() => db.company.remove(db.myServer().homeGroupId!))
    assert.throws(() => workspace({}, { owner: false }).company.list())
    assert.throws(() => new FakeDb().company.list())
    assert.deepStrictEqual(workspace({ createGroups: "off" }).company.list(), [])
  })

  it("get a new owner from their own people, and can be deleted", () => {
    const db = workspace()
    for (const { group } of db.company.list()) {
      const next = db.company.people(group.id).find((p) => p.id !== group.ownerId)
      if (next) assert.strictEqual(db.company.setOwner(group.id, next.id).owner.id, next.id)
      assert.throws(() => db.company.setOwner(group.id, "p_nobody"))
      db.company.remove(group.id)
    }
    assert.deepStrictEqual(db.company.list(), [])
  })
})
