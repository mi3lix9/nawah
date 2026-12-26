import type { Overwrite, OverwriteScope } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { openToAll, openToSome, roomAccess, roomChanges, letIn, letOut, roomStep } from "./roomAccess.ts"

const scope = { kind: "room", id: "r_1" } as unknown as OverwriteScope
const row = (kind: "role" | "member", id: string, allow: Array<string>, deny: Array<string> = []) =>
  ({ scope, target: { kind, id }, allow, deny }) as unknown as Overwrite
const all = "ro_all"

describe("who can see a Room", () => {
  it("everyone, until everyone is kept out", () => {
    assert.deepStrictEqual(roomAccess([], all), { some: false, who: [] })
    assert.deepStrictEqual(roomAccess([row("role", "ro_1", ["ViewRoom"])], all).some, false)
    assert.deepStrictEqual(
      roomAccess(
        [row("role", all, [], ["ViewRoom"]), row("role", "ro_1", ["ViewRoom"]), row("member", "p_1", ["SendMessages"])],
        all,
      ),
      { some: true, who: [{ kind: "role", id: "ro_1" }] },
    )
  })

  it("closing it keeps me in, first, and leaves the other permissions alone", () => {
    const rows = [row("role", all, ["SendMessages"], ["React"])]
    assert.deepStrictEqual(openToSome(rows, all, "p_me"), [
      { target: { kind: "member", id: "p_me" }, allow: ["ViewRoom"], deny: [] },
      { target: { kind: "role", id: all }, allow: ["SendMessages"], deny: ["React", "ViewRoom"] },
    ])
  })

  it("opening it again takes the keep-out away, nothing else", () => {
    const rows = [row("role", all, [], ["ViewRoom", "SendMessages"]), row("role", "ro_1", ["ViewRoom"])]
    assert.deepStrictEqual(openToAll(rows, all), [
      { target: { kind: "role", id: all }, allow: [], deny: ["SendMessages"] },
    ])
  })

  it("one more, one less", () => {
    const rows = [row("member", "p_1", ["ViewRoom", "SendMessages"])]
    assert.deepStrictEqual(letIn(rows, { kind: "role", id: "ro_1" }), {
      target: { kind: "role", id: "ro_1" },
      allow: ["ViewRoom"],
      deny: [],
    })
    assert.deepStrictEqual(letOut(rows, { kind: "member", id: "p_1" }), {
      target: { kind: "member", id: "p_1" },
      allow: ["SendMessages"],
      deny: [],
    })
  })
})

it("the changes a Room makes are counted one permission at a time, who sees it aside", () => {
  assert.strictEqual(
    roomChanges([row("role", all, [], ["ViewRoom", "SendMessages"]), row("role", "ro_1", ["ViewRoom", "React"])]),
    2,
  )
})

describe("moving a Room one step", () => {
  const room = (id: string, sectionId: string | null, position: number) => ({ id, sectionId, position })
  const rooms = [room("a", null, 0), room("b", null, 1), room("c", null, 2), room("d", "s1", 0)]
  const sections = ["s1", "s2"]
  it("past a neighbour", () => {
    assert.deepStrictEqual(roomStep(rooms, sections, "c", -1), { sectionId: null, position: 0.5 })
    assert.deepStrictEqual(roomStep(rooms, sections, "b", -1), { sectionId: null, position: -1 })
    assert.deepStrictEqual(roomStep(rooms, sections, "a", 1), { sectionId: null, position: 1.5 })
  })
  it("at the edge into the next Section, an empty one too", () => {
    assert.deepStrictEqual(roomStep(rooms, sections, "c", 1), { sectionId: "s1", position: -1 })
    assert.deepStrictEqual(roomStep(rooms, sections, "d", 1), { sectionId: "s2", position: 0 })
    assert.deepStrictEqual(roomStep(rooms, sections, "d", -1), { sectionId: null, position: 3 })
  })
  it("nowhere from the very ends", () => {
    assert.strictEqual(roomStep(rooms, sections, "a", -1), null)
    assert.strictEqual(roomStep([...rooms, room("e", "s2", 0)], sections, "e", 1), null)
  })
})
