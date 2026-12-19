import { assert, describe, it } from "@effect/vitest"
import { PERMISSIONS, type Role } from "@nawah/contracts"
import { Effect } from "effect"
import { FakeDb } from "./fake/db.ts"
import { parseMarkdown } from "./markdown.ts"
import {
  assignableRoles,
  canActOn,
  groupMentionCandidates,
  groupMentionHandles,
  groupMentionNames,
  hoistedBlocks,
  knownName,
  overwriteState,
  ROLE_FLAG_GROUPS,
  roleHex,
  setRoles,
  withOverwriteState,
} from "./roles.ts"
import { emptyStore, type Store } from "./store.ts"

const T0 = 1_760_000_000_000

/** The fake's Group as `groups.get` and `roles.list` answer it for me (Ali). */
const loaded = (groupId: string) => {
  const db = new FakeDb(() => T0)
  const view = db.groupInfo(groupId)
  const store: Store = setRoles({ ...emptyStore, groups: { [groupId]: view } }, groupId, db.roleBook.list(groupId))
  return { db, store }
}

const owned = () => {
  const db = new FakeDb(() => T0)
  const id = [...db.groups.values()].find((g) => g.ownerId === db.meId)!.id
  return { db, id }
}

describe("ROLE_FLAG_GROUPS", () => {
  it("holds every flag once", () => {
    const all = ROLE_FLAG_GROUPS.flatMap((g) => g.flags)
    assert.deepStrictEqual([...all].sort(), [...PERMISSIONS].sort())
  })
})

describe("roleHex", () => {
  it("is a theme accent for a known key and null otherwise", () => {
    assert.strictEqual(roleHex("violet"), "#7768c9")
    assert.isNull(roleHex(null))
    assert.isNull(roleHex("sparkly"))
  })
})

describe("overwrite states", () => {
  it("read allow, deny or inherit, and set one flag without touching the others", () => {
    const row = { allow: ["SendMessages"], deny: ["React"] }
    assert.strictEqual(overwriteState(row, "SendMessages"), "allow")
    assert.strictEqual(overwriteState(row, "React"), "deny")
    assert.strictEqual(overwriteState(row, "ViewRoom"), "inherit")
    assert.strictEqual(overwriteState(undefined, "ViewRoom"), "inherit")
    assert.deepStrictEqual(withOverwriteState(row, "React", "allow"), { allow: ["SendMessages", "React"], deny: [] })
    assert.deepStrictEqual(withOverwriteState(row, "SendMessages", "inherit"), { allow: [], deny: ["React"] })
    assert.deepStrictEqual(withOverwriteState(undefined, "ViewRoom", "deny"), { allow: [], deny: ["ViewRoom"] })
  })
})

describe("hoistedBlocks", () => {
  const role = (id: string, position: number, hoist: boolean): Role =>
    ({
      id,
      groupId: "g",
      name: id,
      color: null,
      position,
      permissions: [],
      mentionable: false,
      hoist,
      everyone: false,
    }) as never
  it("puts each member under their highest shown-separately role, highest block first", () => {
    const roles = [role("mods", 2, true), role("vip", 3, false), role("helpers", 1, true)]
    const members = [
      { memberId: "a", roleIds: ["helpers", "mods"] },
      { memberId: "b", roleIds: ["helpers"] },
      { memberId: "c", roleIds: ["vip"] },
      { memberId: "d", roleIds: [] },
    ] as never as ReadonlyArray<{ memberId: never; roleIds: ReadonlyArray<never> }>
    const out = hoistedBlocks(roles, members)
    assert.deepStrictEqual(
      out.blocks.map((b) => [b.role.id, b.members.map((m) => m.memberId)]),
      [
        ["mods", ["a"]],
        ["helpers", ["b"]],
      ],
    )
    assert.deepStrictEqual(
      out.rest.map((m) => m.memberId),
      ["c", "d"],
    )
  })
})

describe("as the owner", () => {
  it.effect("I may act on anyone but myself, and give every role but @everyone", () =>
    Effect.sync(() => {
      const { id } = owned()
      const { store } = loaded(id)
      const view = store.groups[id]!
      const others = view.members.filter((m) => m.memberId !== view.me.memberId)
      assert.isNotEmpty(others)
      for (const other of others) {
        assert.isTrue(canActOn(store, id, other.memberId, "BanMembers"))
        assert.isTrue(canActOn(store, id, other.memberId, "RemoveMembers"))
      }
      assert.isFalse(canActOn(store, id, view.me.memberId, "BanMembers"))
      assert.deepStrictEqual(
        assignableRoles(store, id).map((r) => r.name),
        ["Admin"],
      )
    }),
  )

  it.effect("offers @everyone, @room and every role to mention", () =>
    Effect.sync(() => {
      const { id } = owned()
      const { store } = loaded(id)
      const room = store.groups[id]!.rooms[0]!.room.id
      assert.deepStrictEqual(
        groupMentionCandidates(store, id, room, "").map((c) => c.name),
        ["everyone", "room", "Admin"],
      )
      assert.deepStrictEqual(
        groupMentionCandidates(store, id, room, "ev").map((c) => c.kind),
        ["everyone"],
      )
    }),
  )
})

describe("as a plain member", () => {
  it.effect("I may act on nobody, give no role, and mention only mentionable roles", () =>
    Effect.sync(() => {
      const db = new FakeDb(() => T0)
      const id = [...db.groups.values()].find(
        (g) => db.members.find((m) => m.groupId === g.id && m.memberId === db.meId)?.role === "member",
      )!.id
      const { store } = loaded(id)
      const view = store.groups[id]!
      for (const m of view.members) assert.isFalse(canActOn(store, id, m.memberId, "RemoveMembers"))
      assert.deepStrictEqual(assignableRoles(store, id), [])
      const room = view.rooms[0]!.room.id
      assert.deepStrictEqual(groupMentionCandidates(store, id, room, ""), [])
      const roles = store.roles[id]!.map((r) => (r.name === "Admin" ? { ...r, mentionable: true } : r))
      assert.deepStrictEqual(
        groupMentionCandidates(setRoles(store, id, roles), id, room, "").map((c) => c.name),
        ["Admin"],
      )
    }),
  )
})

describe("knownName", () => {
  it.effect("finds a name in any loaded conversation's members, else null", () =>
    Effect.sync(() => {
      const db = new FakeDb(() => T0)
      const groupId = owned().id
      const view = db.conversationInfo(db.groupInfo(groupId).rooms[0]!.room.conversationId)
      const someone = view.members.people[0]!.person
      const store = { ...emptyStore, conversations: { c: view } } as never as Store
      assert.strictEqual(knownName(store, someone.id), someone.displayName)
      assert.isNull(knownName(store, "p_nobody"))
    }),
  )
})

describe("groupMentionHandles", () => {
  it("names @everyone, @room and roles as the parser's handles", () => {
    const roles = [{ name: "Mods" }, { name: "Core team" }, { name: "@everyone" }]
    assert.deepStrictEqual([...groupMentionHandles("hi @everyone and @mods, @Core team: see @room", roles)].sort(), [
      "core team",
      "everyone",
      "mods",
      "room",
    ])
    assert.strictEqual(groupMentionHandles("mail a@mods.com", roles).size, 0)
  })
})

describe("parseMarkdown with Group names", () => {
  it("reads a role name with spaces as one mention, shown as written", () => {
    const names = groupMentionNames([
      { name: "@everyone", everyone: true },
      { name: "Core team", everyone: false },
      { name: "Core", everyone: false },
    ])
    const [p] = parseMarkdown("ping @core Team and @Core, then @everyone; not a@core team or @core teams", names)
    const mentions = (p as { children: ReadonlyArray<{ type: string; handle?: string; text?: string }> }).children
      .filter((i) => i.type === "mention")
      .map((i) => [i.handle, i.text])
    assert.deepStrictEqual(mentions, [
      ["core team", "core Team"],
      ["core", "Core"],
      ["everyone", "everyone"],
      // "@core teams": "Core team" doesn't end there, so the shorter "Core" matches.
      ["core", "core"],
    ])
    // The highlight set agrees with the parser's handles.
    assert.isTrue(groupMentionHandles("hi @Core team", [{ name: "Core team" }]).has("core team"))
  })

  it("leaves bodies alone without names", () => {
    const [p] = parseMarkdown("hi @core team")
    const kids = (p as { children: ReadonlyArray<{ type: string; handle?: string }> }).children
    assert.deepStrictEqual(
      kids.filter((i) => i.type === "mention").map((i) => i.handle),
      ["core"],
    )
  })
})
