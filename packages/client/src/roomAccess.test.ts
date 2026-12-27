import type { Overwrite, OverwriteScope } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { FakeDb } from "./fake/db.ts"
import { mayWith, roomChanges, roomSight, roomStep, sightChange, withAccessRow, withSight } from "./roomAccess.ts"

const scope = { kind: "room", id: "r_1" } as unknown as OverwriteScope
const row = (kind: "role" | "member", id: string, allow: Array<string>, deny: Array<string> = []) =>
  ({ scope, target: { kind, id }, allow, deny }) as unknown as Overwrite
const all = "ro_all"

const roles = [
  { id: all, everyone: true, permissions: ["ViewRoom", "SendMessages"] },
  { id: "ro_1", everyone: false, permissions: [] },
  { id: "ro_2", everyone: false, permissions: [] },
  { id: "ro_admin", everyone: false, permissions: ["Administrator"] },
] as never
const closed = [row("role", all, [], ["ViewRoom"])]
const nobody = () => []
const me = { roleIds: [], memberId: "p_me" }

describe("who can see a Room", () => {
  it("everyone, until it or its Section keeps everyone out", () => {
    assert.deepStrictEqual(roomSight(roles, [[], []], nobody), { all: true, roles: [], members: [] })
    assert.deepStrictEqual(roomSight(roles, [[], closed], nobody), { all: false, roles: [], members: [] })
    assert.deepStrictEqual(roomSight(roles, [closed, []], nobody), { all: false, roles: [], members: [] })
  })

  it("who the Section lets in is let into its Rooms, until the Room itself keeps everyone out", () => {
    const some = [...closed, row("role", "ro_1", ["ViewRoom"]), row("member", "p_1", ["ViewRoom"])]
    assert.deepStrictEqual(roomSight(roles, [some, []], nobody), { all: false, roles: ["ro_1"], members: ["p_1"] })
    assert.deepStrictEqual(roomSight(roles, [some, closed], nobody), { all: false, roles: [], members: [] })
  })

  it("names who is kept out of a Room everyone else sees", () => {
    assert.deepStrictEqual(roomSight(roles, [[], [row("role", "ro_2", [], ["ViewRoom"])]], nobody), {
      all: true,
      roles: ["ro_2"],
      members: [],
    })
  })

  it("opening a Room inside a closed Section needs a yes of its own; closing it again takes that back", () => {
    const everyone = { kind: "role", id: all } as const
    const open = withSight(roles, [closed, []], all, everyone, true)
    assert.deepStrictEqual(open, { target: everyone, allow: ["ViewRoom"], deny: [] } as never)
    const rows = withAccessRow([], scope, open)
    assert.isTrue(roomSight(roles, [closed, rows], nobody).all)
    assert.deepStrictEqual(withSight(roles, [closed, rows], all, everyone, false).allow, [])
    // In the open, closing is a no and opening again only takes it away.
    assert.deepStrictEqual(withSight(roles, [[], []], all, everyone, false).deny, ["ViewRoom"])
    assert.deepStrictEqual(withSight(roles, [[], closed], all, everyone, true), {
      target: everyone,
      allow: [],
      deny: [],
    } as never)
  })

  it("taking out someone the Section lets in needs a no of its own, and leaves their other answers alone", () => {
    const some = [...closed, row("member", "p_1", ["ViewRoom"])]
    assert.deepStrictEqual(
      withSight(roles, [some, [row("member", "p_1", ["React"])]], all, { kind: "member", id: "p_1" }, false),
      { target: { kind: "member", id: "p_1" }, allow: ["React"], deny: ["ViewRoom"] } as never,
    )
  })
})

describe("who a change shows or hides a Room", () => {
  it("nobody, when both Sections say the same", () => {
    assert.isNull(sightChange(roles, [closed, []], [closed, []], nobody, me))
    assert.isNull(sightChange(roles, [[], []], [[row("role", all, [], ["React"])], []], nobody, me))
  })

  it("out of a closed Section everyone gains it, those let in keep it", () => {
    const some = [...closed, row("role", "ro_1", ["ViewRoom"])]
    const change = sightChange(roles, [some, []], [[], []], nobody, me)!
    assert.isTrue(change.gains.all)
    assert.deepStrictEqual(change.loses, { all: false, roles: [], members: [] })
    assert.strictEqual(change.me, "gains")
  })

  it("into a closed one everyone but them loses it, me too unless I can do everything", () => {
    const some = [...closed, row("role", "ro_1", ["ViewRoom"]), row("member", "p_1", ["ViewRoom"])]
    const change = sightChange(roles, [[], []], [some, []], nobody, me)!
    assert.isTrue(change.loses.all)
    assert.deepStrictEqual(change.keep, { roles: ["ro_1"], members: ["p_1"] })
    assert.strictEqual(change.me, "loses")
    assert.isNull(sightChange(roles, [[], []], [some, []], nobody, { ...me, roleIds: ["ro_admin"] })!.me)
  })

  it("one person taken out is named alone, and not when a role still shows it to them", () => {
    const with1 = [...closed, row("member", "p_1", ["ViewRoom"])]
    assert.deepStrictEqual(sightChange(roles, [[], with1], [[], closed], nobody, me)!.loses, {
      all: false,
      roles: [],
      members: ["p_1"],
    })
    const role1 = row("role", "ro_1", ["ViewRoom"])
    assert.isNull(sightChange(roles, [[], [...with1, role1]], [[], [...closed, role1]], () => ["ro_1"], me))
  })
})

it("every answer is the server's, whatever a Section and a Room say", () => {
  const db = new FakeDb(() => 1_760_000_000_000)
  const groupId = [...db.groups.values()].find((g) => g.ownerId === db.meId)!.id
  const inside = [...db.rooms.values()].find((r) => r.groupId === groupId && r.sectionId !== null)!
  const everyone = db.roleBook.list(groupId).find((r) => r.everyone)!
  const helper = db.roleBook.create(groupId, {
    name: "Helper",
    color: null,
    permissions: [],
    mentionable: false,
    hoist: false,
  })
  const others = db.members.filter((m) => m.groupId === groupId && m.memberId !== db.meId).map((m) => m.memberId)
  db.roleBook.assign(groupId, others[0]!, helper.id, true)
  const scopes = [
    { kind: "section", id: inside.sectionId! },
    { kind: "room", id: inside.id },
  ] as const
  const targets = [
    { kind: "role", id: everyone.id },
    { kind: "role", id: helper.id },
    { kind: "member", id: others[0]! },
  ] as const
  // Every mix of yes, no and nothing for the three targets in both places.
  for (let mix = 0; mix < 3 ** 6; mix++) {
    scopes.forEach((at, i) =>
      targets.forEach((target, j) => {
        const state = Math.floor(mix / 3 ** (i * 3 + j)) % 3
        db.roleBook.overwritesSet(at, target, state === 1 ? ["ViewRoom"] : [], state === 2 ? ["ViewRoom"] : [])
      }),
    )
    const layers = scopes.map((at) => db.roleBook.overwritesGet(at))
    const now = db.roleBook.list(groupId)
    for (const m of db.members.filter((x) => x.groupId === groupId && x.memberId !== db.meId))
      assert.strictEqual(
        mayWith(now, layers, { roleIds: m.roleIds, memberId: m.memberId }, "ViewRoom"),
        db.roleBook.roomPermissions(inside, m.memberId).includes("ViewRoom"),
        `${m.memberId} ${mix}`,
      )
  }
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
