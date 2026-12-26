import { assert, describe, it } from "@effect/vitest"
import { type ChatRef, type LiveEvent, MUTE_FOREVER } from "@nawah/contracts"
import { applyLive } from "../live.ts"
import { countedRooms, rowCounts } from "../notify.ts"
import { unreadConversations } from "../select.ts"
import { emptyStore, type Store } from "../store.ts"
import { FakeDb, FakeError } from "./db.ts"

const T0 = 1_790_000_000_000
const fresh = () => {
  const db = new FakeDb(() => T0)
  db.delay = 0
  return db
}
const throwsTag = (f: () => unknown, tag: FakeError["tag"]) => {
  try {
    f()
  } catch (e) {
    assert.strictEqual((e as FakeError).tag, tag)
    return
  }
  assert.fail(`expected ${tag}`)
}
/** A Group of mine with more than one Room, and one of them. */
const place = (db: FakeDb) => {
  const row = db
    .homeRows()
    .find(
      (r) =>
        r.type === "group" && r.unreadRooms > 0 && [...db.rooms.values()].filter((x) => x.groupId === r.group.id)[1],
    )
  if (row?.type !== "group") throw new Error("no such Group in the demo")
  const room = db.groupInfo(row.group.id).rooms.find((r) => r.unread)!
  const group: ChatRef = { _tag: "Group", id: row.group.id }
  const inRoom: ChatRef = { _tag: "Conversation", id: room.room.conversationId }
  const now = () => db.homeRows().find((r) => r.type === "group" && r.group.id === row.group.id)!
  return { group, inRoom, room, now, groupId: row.group.id }
}

describe("levels and mutes in the fake", () => {
  it("a Room follows its Group until it has a level of its own", () => {
    const db = fresh()
    const { group, inRoom, now } = place(db)
    const counted = () => {
      const row = now()
      return row.type === "group" ? row.badgeRooms! : 0
    }
    const all = counted()
    db.chats.setLevel(inRoom, "nothing")
    assert.strictEqual(counted(), all - 1)
    db.chats.setLevel(group, "nothing")
    assert.strictEqual(counted(), 0)
    db.chats.setLevel(inRoom, "all")
    assert.strictEqual(counted(), 1)
    db.chats.setLevel(inRoom, null)
    db.chats.setLevel(group, null)
    assert.strictEqual(counted(), all)
  })

  it("the store follows a change made on another device", () => {
    const db = fresh()
    const { group, inRoom, groupId } = place(db)
    const events: Array<LiveEvent> = []
    db.listen((e) => events.push(e))
    const { me: _me, ...view } = db.groupInfo(groupId)
    let store: Store = {
      ...emptyStore,
      home: db.homeRows(),
      groups: { [groupId]: { ...view, memberList: null } as never },
    }
    const row = () => store.home.find((r) => r.type === "group" && r.group.id === groupId)!
    const before = countedRooms(store, row() as never, T0)
    const total = unreadConversations(store, T0)
    db.folders.mute(inRoom, MUTE_FOREVER)
    for (const e of events.splice(0)) store = applyLive(store, e, { openConversationId: null })
    assert.strictEqual(countedRooms(store, row() as never, T0), before - 1)
    db.chats.setLevel(group, "nothing")
    for (const e of events.splice(0)) store = applyLive(store, e, { openConversationId: null })
    assert.isFalse(rowCounts(store, row(), T0))
    assert.strictEqual(unreadConversations(store, T0), total - 1)
  })

  it("mutes a thread, and says so in ThreadSubscribed", () => {
    const db = fresh()
    const root = [...db.messages.values()].flat().find((m) => m.lastReplyAt !== null && m.threadRootId === null)!
    const events: Array<LiveEvent> = []
    db.listen((e) => events.push(e))
    db.chats.muteThread(root.id, MUTE_FOREVER)
    assert.strictEqual(db.thread(root.id).mutedUntil, MUTE_FOREVER)
    const store = events.reduce((s, e) => applyLive(s, e, { openConversationId: null }), emptyStore)
    assert.strictEqual(store.threadMuted[root.id], MUTE_FOREVER)
    db.chats.muteThread(root.id, null)
    const after = events.slice(1).reduce((s, e) => applyLive(s, e, { openConversationId: null }), store)
    assert.isUndefined(after.threadMuted[root.id])
  })
})

describe("search in every chat in the fake", () => {
  it("pages through every hit once, newest first, each with its chat", () => {
    const db = fresh()
    const whole = db.chats.searchAll("th", null, 50)
    assert.isAbove(new Set(whole.hits.map((h) => h.conversation.id)).size, 1)
    const seen: Array<string> = []
    let before = null as (typeof whole)["next"]
    do {
      const page = db.chats.searchAll("th", before, 3)
      seen.push(...page.hits.map((h) => h.message.id))
      before = page.next
    } while (before !== null && seen.length < whole.hits.length)
    assert.deepStrictEqual(
      seen.slice(0, whole.hits.length),
      whole.hits.map((h) => h.message.id as string),
    )
    const times = whole.hits.map((h) => h.message.createdAt)
    assert.deepStrictEqual(
      times,
      [...times].sort((a, b) => b - a),
    )
    throwsTag(() => db.chats.searchAll(" a ", null, 10), "Invalid")
  })

  it("finds Arabic however it is spelled, in one chat too, and shows it as written", () => {
    const db = fresh()
    const c = [...db.conversations.values()].find((x) => x.kind === "chat" && db.participants.get(x.id)!.has(db.meId))!
    for (const [said, query] of [
      ["أحمد", "احمد"],
      ["مَرْحَبًا", "مرحبا"],
      ["مرحـــبا", "مرحبا"],
      ["المدرسة", "المدرسه"],
      ["مستشفى", "مستشفي"],
    ] as const) {
      const { id } = db.insertMessage({ conversationId: c.id, authorId: db.meId, body: `qzx ${said}` })
      const all = db.chats.searchAll(`qzx ${query}`, null, 50).hits.map((h) => h.message)
      assert.strictEqual(all.find((m) => m.id === id)?.body, `qzx ${said}`)
      assert.isTrue(db.searchMessages(c.id, `qzx ${query}`, 50).some((m) => m.id === id))
    }
    throwsTag(() => db.chats.searchAll("ـــ", null, 10), "Invalid")
    throwsTag(() => db.searchMessages(c.id, "ـــ", 10), "Invalid")
  })

  it("in a private Channel linked into my Group, only the topics the link shows, comments too", () => {
    const db = fresh()
    const { group } = db.createGroup("Readers", "general")
    const ch = [...db.channels.channels.values()].find((x) => x.topics.length > 1)!
    db.channels.channels.set(ch.id, { ...ch, visibility: "private" })
    const [shown, other] = ch.topics.map((t) => t.id as string) as [string, string]
    const post = (body: string, tags: Array<string>) => {
      const m = db.insertMessage({ conversationId: ch.conversationId, authorId: "p_omar", body })
      return db.replace({ ...m, channelId: ch.id, tags } as never)
    }
    const a = post("qzx shown", [shown])
    const b = post("qzx other", [other])
    post("qzx none", [])
    for (const [root, body] of [
      [a, "qzx comment shown"],
      [b, "qzx comment other"],
    ] as const)
      db.insertMessage({ conversationId: ch.conversationId, authorId: "p_omar", body, threadRootId: root.id })
    const found = () =>
      db.chats
        .searchAll("qzx", null, 50)
        .hits.map((h) => h.message.body)
        .sort()
    db.channels.links.length = 0
    db.channels.links.push({ channelId: ch.id, groupId: group.id, sectionId: null, position: 1, topicIds: [shown] })
    db.channels.members.get(ch.id)?.delete(db.meId)
    assert.deepStrictEqual(found(), ["qzx comment shown", "qzx shown"])
    db.channels.links[0] = { ...db.channels.links[0]!, topicIds: null }
    assert.strictEqual(found().length, 5)
  })
})

describe("messages I deleted only for me in the fake", () => {
  it("are left out of the search in every chat", () => {
    const db = fresh()
    const [first] = db.chats.searchAll("th", null, 50).hits
    db.hide([first!.message.id])
    assert.isFalse(db.chats.searchAll("th", null, 50).hits.some((h) => h.message.id === first!.message.id))
  })
})

describe("personal invite links in the fake", () => {
  it("opens a Chat whatever their rule says; a block reads as a dead link", () => {
    const db = fresh()
    const stranger = [...db.people.keys()].find(
      (p) =>
        p !== db.meId && !db.homeRows().some((r) => r.type === "conversation" && r.members.people[0]?.person.id === p),
    )!
    db.theirPrivacy.set(stranger, { messages: { base: "nobody", allow: [], deny: [] } })
    db.chats.invites.set("theirs", stranger)
    throwsTag(() => db.openChat(stranger), "Forbidden")
    assert.strictEqual(db.chats.previewInvite("theirs").personId, stranger as never)
    assert.strictEqual(db.chats.openInvite("theirs").kind, "chat")
    db.blockedMe.add(stranger)
    throwsTag(() => db.chats.previewInvite("theirs"), "NotFound")
    throwsTag(() => db.chats.openInvite("dead"), "NotFound")
  })

  it("never leaves a Chat request, and accepts one that waits", () => {
    const db = fresh()
    const stranger = (handle: string) => {
      const p = { ...db.people.get("p_omar")!, id: `p_${handle}` as never, handle }
      db.people.set(p.id, p)
      db.status.set(p.id, { ...db.status.get("p_omar")!, personId: p.id })
      db.chats.invites.set(handle, p.id)
      return p.id as string
    }
    stranger("one")
    assert.isNull(db.chats.openInvite("one").request)
    const asked = db.openChat(stranger("two"))
    assert.isNotNull(asked.request)
    const open = db.chats.openInvite("two")
    assert.deepStrictEqual([open.id, open.request], [asked.id, null])
  })

  it("replacing my link kills the old one", () => {
    const db = fresh()
    const old = db.chats.inviteCode()
    assert.strictEqual(db.chats.inviteCode(), old)
    assert.isTrue(db.chats.previewInvite(old).mine)
    throwsTag(() => db.chats.openInvite(old), "Invalid")
    assert.notStrictEqual(db.chats.resetInvite(), old)
    throwsTag(() => db.chats.previewInvite(old), "NotFound")
  })
})
