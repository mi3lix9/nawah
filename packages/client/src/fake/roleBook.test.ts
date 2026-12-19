import { assert, describe, it } from "@effect/vitest"
import type { LiveEvent } from "@nawah/contracts"
import { emptyStore, applyLive } from "../index.ts"
import { FakeDb, FakeError } from "./db.ts"

const refuses = (f: () => unknown, tag: FakeError["tag"], message?: RegExp) => {
  try {
    f()
  } catch (e) {
    assert.instanceOf(e, FakeError)
    assert.strictEqual((e as FakeError).tag, tag)
    if (message) assert.match((e as FakeError).message, message)
    return
  }
  assert.fail(`expected ${tag}`)
}

const db = () => new FakeDb(() => 1_760_000_000_000)
const book = (d: FakeDb) => d.roleBook

describe("the fake's roles, overwrites and bans follow the server's rules", () => {
  it("I own g_team: roles list with @everyone first; create, update, move, delete, assign", () => {
    const d = db()
    const b = book(d)
    assert.deepStrictEqual(
      b.list("g_team").map((r) => r.name),
      ["@everyone", "Admin"],
    )
    const mods = b.create("g_team", {
      name: "Mods",
      color: null,
      permissions: ["ManageMessages"],
      mentionable: true,
      hoist: false,
    })
    assert.strictEqual(mods.position, 1)
    assert.deepStrictEqual(
      b.list("g_team").map((r) => [r.name, r.position]),
      [
        ["@everyone", 0],
        ["Mods", 1],
        ["Admin", 2],
      ],
    )
    refuses(
      () => b.create("g_team", { name: "mods", color: null, permissions: [], mentionable: false, hoist: false }),
      "Conflict",
    )
    refuses(
      () => b.create("g_team", { name: "everyone", color: null, permissions: [], mentionable: false, hoist: false }),
      "Invalid",
    )
    refuses(() => b.update(b.list("g_team")[0]!.id, { name: "all" }), "Invalid", /renamed/)
    assert.strictEqual(b.update(mods.id, { name: "Moderators" }).name, "Moderators")
    const m = b.assign("g_team", "p_hassan", mods.id, true)
    assert.deepStrictEqual(m.roleIds, [mods.id])
    assert.deepStrictEqual(
      b.move(mods.id, 1).map((r) => r.position),
      [0, 1, 2],
    )
    b.remove(mods.id)
    assert.deepStrictEqual(d.groupInfo("g_team").members.find((x) => x.memberId === "p_hassan")!.roleIds, [])
    assert.deepStrictEqual(
      b.list("g_team").map((r) => r.position),
      [0, 1],
    )
  })

  it("a plain member of g_book can't manage roles, overwrites or bans, and the message names the flag", () => {
    const d = db()
    const b = book(d)
    refuses(
      () =>
        b.list("g_book") &&
        b.create("g_book", { name: "x", color: null, permissions: [], mentionable: false, hoist: false }),
      "Forbidden",
      /ManageRoles/,
    )
    refuses(() => b.ban("g_book", "p_hassan", null), "Forbidden", /BanMembers/)
    refuses(() => b.banList("g_book", null, 10), "Forbidden", /BanMembers/)
    refuses(() => b.transferOwnership("g_book", "p_hassan"), "Forbidden", /owner/)
  })

  it("a private room is listed for me (its maker); deny ViewRoom takes a room away with HomeRowRemoved, inherit gives it back", () => {
    const d = db()
    const b = book(d)
    const events: Array<LiveEvent> = []
    d.listen((e) => events.push(e))
    const room = d.addRoom("g_team", "secret", null, null)
    b.makePrivate(room, { roleIds: [], memberIds: [] })
    assert.isTrue(d.groupInfo("g_team").rooms.some((r) => r.room.id === room.id))
    assert.isFalse(d.participants.get(room.conversationId)!.has("p_hassan"))
    // I take it from myself? the owner holds everything: overwrites on me don't hide the room.
    b.overwritesSet({ kind: "room", id: room.id }, { kind: "member", id: "p_hassan" }, ["ViewRoom"], [])
    assert.isTrue(d.participants.get(room.conversationId)!.has("p_hassan"))
    b.overwritesSet({ kind: "room", id: room.id }, { kind: "member", id: "p_hassan" }, [], [])
    assert.isFalse(d.participants.get(room.conversationId)!.has("p_hassan"))
    assert.deepStrictEqual(
      b.overwritesGet({ kind: "room", id: room.id }).map((o) => o.target.kind),
      ["role", "member"],
    )
    refuses(
      () => b.overwritesSet({ kind: "room", id: room.id }, { kind: "role", id: "nope" }, [], ["React"]),
      "NotFound",
    )
    refuses(
      () => b.overwritesSet({ kind: "room", id: room.id }, { kind: "member", id: "p_hassan" }, ["ManageRoles"], []),
      "Invalid",
    )
    assert.isTrue(events.some((e) => e._tag === "GroupChanged"))
  })

  it("my permissions come from my roles: a plain member of g_book holds the @everyone defaults, the owner everything", () => {
    const d = db()
    assert.deepStrictEqual(d.groupInfo("g_book").myPermissions, [...book(d).rolesOf("g_book")[0]!.permissions])
    assert.isTrue(d.groupInfo("g_team").myPermissions.includes("Administrator"))
  })

  it("bans: the member goes, join is refused with the server's words, unban and the list work", () => {
    const d = db()
    const b = book(d)
    b.ban("g_team", "p_hussein", "spam")
    assert.isFalse(d.groupInfo("g_team").members.some((m) => m.memberId === "p_hussein"))
    assert.deepStrictEqual(
      b.banList("g_team", null, 10).map((x) => [x.memberId, x.reason]),
      [["p_hussein", "spam"]],
    )
    refuses(() => b.ban("g_team", "p_ali", null), "Invalid")
    refuses(() => b.unban("g_team", "p_zahraa"), "NotFound")
    assert.isTrue(b.isBanned("g_team", "p_hussein"))
    b.unban("g_team", "p_hussein")
    assert.deepStrictEqual(b.banList("g_team", null, 10), [])
  })

  it("transferOwnership: to a person in the Group; I become a member and can no longer manage roles", () => {
    const d = db()
    const b = book(d)
    const g = b.transferOwnership("g_team", "p_hussein")
    assert.strictEqual(g.ownerId, "p_hussein")
    assert.strictEqual(d.groupInfo("g_team").me.role, "member")
    refuses(
      () =>
        b.list("g_team") &&
        b.create("g_team", { name: "x", color: null, permissions: [], mentionable: false, hoist: false }),
      "Forbidden",
    )
  })

  it("the store keeps a lost room's cache out: HomeRowRemoved with a conversation drops its flow and Inbox items", () => {
    const d = db()
    const room = d.groupInfo("g_team").rooms[0]!.room
    const withCache = {
      ...emptyStore,
      messages: { [room.conversationId]: [] },
      inbox: [{ conversationId: room.conversationId } as never],
    }
    const next = applyLive(
      withCache,
      { _tag: "HomeRowRemoved", conversationId: room.conversationId, groupId: null },
      {} as never,
    )
    assert.isUndefined(next.messages[room.conversationId])
    assert.deepStrictEqual(next.inbox, [])
  })
})
