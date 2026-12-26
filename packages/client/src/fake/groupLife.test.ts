import { assert, describe, it } from "@effect/vitest"
import { DELETED_GROUP_MS, type LiveEvent, type MemberCursor } from "@nawah/contracts"
import { FakeDb, FakeError } from "./db.ts"

const refuses = (f: () => unknown, tag: FakeError["tag"]) => {
  try {
    f()
  } catch (e) {
    assert.instanceOf(e, FakeError)
    assert.strictEqual((e as FakeError).tag, tag)
    return
  }
  assert.fail(`expected ${tag}`)
}

const world = () => {
  const clock = { t: 1_760_000_000_000 }
  const db = new FakeDb(() => clock.t)
  const events: Array<LiveEvent> = []
  db.listen((e) => events.push(e))
  const { group, room } = db.createGroup("Trip", "general")
  const others = [...db.people.keys()].filter((p) => p !== db.meId)
  return { db, life: db.groupLife, clock, events, group, room, others }
}

describe("the fake's Group life cycle follows the server's rules", () => {
  it("adds people, and skips who refuses, who is banned and who doesn't exist", () => {
    const w = world()
    const [a, b, c] = w.others as [string, string, string]
    w.db.theirPrivacy.set(b, { groupAdds: { base: "nobody", allow: [], deny: [] } })
    w.db.theirPrivacy.delete(a)
    w.db.theirPrivacy.delete(c)
    const first = w.life.addPeople(w.group.id, [a, b, "p_nobody"])
    assert.deepStrictEqual(
      [first.added.map((m) => m.memberId as string), first.skipped as ReadonlyArray<string>],
      [[a], [b, "p_nobody"]],
    )
    assert.isTrue(w.db.participants.get(w.room.conversationId)!.has(a))
    w.life.addPeople(w.group.id, [c])
    w.db.roleBook.ban(w.group.id, c, null)
    assert.deepStrictEqual(w.life.addPeople(w.group.id, [a, c]), { added: [], skipped: [c as never] })
  })

  it("invites: listed until stopped, used up or ended, and the card says which", () => {
    const w = world()
    const codes = [1, 2, 3].map((h) => w.db.createInvite(w.group.id, h * 3_600_000, h === 2 ? 1 : null).code)
    const page = w.life.invites(w.group.id, null, 2)
    assert.deepStrictEqual(
      page.invites.map((i) => i.code),
      [codes[2], codes[1]],
    )
    assert.deepStrictEqual(
      w.life.invites(w.group.id, page.next, 2).invites.map((i) => i.code),
      [codes[0]],
    )
    assert.strictEqual(w.life.card(codes[0]!)._tag, "Works")
    w.life.stopInvite(w.group.id, codes[2]!)
    w.db.invites.set(codes[1]!, { ...w.db.invites.get(codes[1]!)!, uses: 1 })
    w.clock.t += 3_600_000
    assert.deepStrictEqual(
      [codes[2]!, codes[1]!, codes[0]!, "nope"].map((c) => w.life.card(c)),
      (["stopped", "used-up", "ended", "unknown"] as const).map((why) => ({ _tag: "Dead" as const, why })),
    )
    assert.deepStrictEqual(w.life.invites(w.group.id, null, 10).invites, [])
    refuses(() => w.db.previewInvite(codes[2]!), "NotFound")
    refuses(() => w.life.stopInvite(w.group.id, codes[2]!), "NotFound")
  })

  it("search in every chat leaves a deleted Group out until it is back", () => {
    const w = world()
    w.db.insertMessage({ conversationId: w.room.conversationId, authorId: w.db.meId, body: "xylophone" })
    const found = () => w.db.chats.searchAll("xylophone", null, 10).hits.length
    assert.strictEqual(found(), 1)
    w.life.remove(w.group.id)
    assert.strictEqual(found(), 0)
    w.life.restore(w.group.id)
    assert.strictEqual(found(), 1)
  })

  it("deletes a Group and brings it back for 30 days; only the owner", () => {
    const w = world()
    const { code } = w.db.createInvite(w.group.id, 3_600_000, null)
    refuses(() => w.life.remove("g_book"), "Forbidden")
    const deleted = w.life.remove(w.group.id)
    assert.strictEqual(deleted.goneAt, w.clock.t + DELETED_GROUP_MS)
    assert.deepInclude(w.events.at(-1), { _tag: "HomeRowRemoved", groupId: w.group.id })
    refuses(() => w.db.groupInfo(w.group.id), "NotFound")
    assert.isFalse(w.db.homeRows().some((r) => r.type === "group" && r.group.id === w.group.id))
    assert.deepStrictEqual(w.life.card(code), { _tag: "Dead", why: "stopped" })
    assert.deepStrictEqual(w.life.list(), [deleted])
    w.clock.t += DELETED_GROUP_MS - 1
    w.life.restore(w.group.id)
    assert.strictEqual(w.db.groupInfo(w.group.id).rooms.length, 1)
    w.life.remove(w.group.id)
    w.clock.t += DELETED_GROUP_MS
    assert.deepStrictEqual(w.life.list(), [])
    refuses(() => w.life.restore(w.group.id), "NotFound")
  })

  it("members come in pages, and the search looks in names, handles and my names for people", () => {
    const w = world()
    const [a, b] = w.others as [string, string]
    w.db.theirPrivacy.clear()
    w.life.addPeople(w.group.id, [a, b])
    const seen: Array<string> = []
    let after: MemberCursor | null = null
    do {
      const page = w.life.memberPage(w.group.id, "", after, 1)
      assert.strictEqual(page.total, 3)
      assert.strictEqual(page.profiles.people.length, 1)
      seen.push(...page.members.map((m) => m.memberId))
      after = page.next
    } while (after !== null)
    assert.sameMembers(seen, [w.db.meId, a, b])
    w.db.contacts.set(a, { name: "Zorro", createdAt: 1 })
    assert.deepStrictEqual(
      w.life.memberPage(w.group.id, "zorr", null, 10).members.map((m) => m.memberId as string),
      [a],
    )
  })
})
