import { type LiveEvent, type Message } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { FakeDb, FakeError } from "./db.ts"

const fresh = () => {
  const db = new FakeDb(() => 10_000_000_000)
  db.delay = 0
  const events: Array<LiveEvent> = []
  db.listen((e) => events.push(e))
  return { db, events, ch: db.channels }
}

const throwsTag = (f: () => unknown, tag: FakeError["tag"]) => {
  try {
    f()
  } catch (e) {
    assert.instanceOf(e, FakeError)
    assert.strictEqual((e as FakeError).tag, tag)
    return
  }
  assert.fail(`expected ${tag}`)
}

const conv = (db: FakeDb, channelId: string) => db.channels.get(channelId).conversationId

const send = (db: FakeDb, channelId: string, body: string, extra: Partial<Parameters<FakeDb["send"]>[0]> = {}) =>
  db.send({
    conversationId: conv(db, channelId),
    body,
    clientId: `cl_${Math.random()}`,
    threadRootId: null,
    alsoSentToRoom: false,
    ...extra,
  })

describe("fake channels", () => {
  it("seeds my channels with their show-in, topics and unread posts", () => {
    const { ch } = fresh()
    const mine = Object.fromEntries(ch.listMine().map((r) => [r.channel.id, r]))
    assert.deepStrictEqual(Object.keys(mine).sort(), ["ch_dev", "ch_family", "ch_tech"])
    assert.strictEqual(mine["ch_dev"]!.membership!.role, "owner")
    assert.strictEqual(mine["ch_tech"]!.membership!.showIn, "feed")
    assert.strictEqual(mine["ch_family"]!.membership!.showIn, "chats")
    assert.strictEqual(mine["ch_tech"]!.unreadPosts, 5)
    assert.strictEqual(mine["ch_dev"]!.channel.topics.length, 3)
  })

  it("admins post; subscribers can't; a post gets the topic and the signature", () => {
    const { db } = fresh()
    const post = send(db, "ch_dev", "New build", { topicId: "tips" })
    assert.strictEqual(post.channelId, "ch_dev")
    assert.deepStrictEqual(post.tags, ["tips"])
    assert.strictEqual(post.signature, "Ali Al-Shaikh")
    throwsTag(() => send(db, "ch_dev", "x", { topicId: "nope" }), "Invalid")
    throwsTag(() => send(db, "ch_tech", "I'm only a subscriber"), "Forbidden")
  })

  it("unsigned posts show the channel as author to subscribers", () => {
    const { db } = fresh()
    const posts = db.list(conv(db, "ch_family"), null, 50).filter((m: Message) => m.channelId !== null)
    assert.isTrue(posts.length > 0)
    for (const p of posts) assert.strictEqual(p.authorId as string, "ch_family")
    // As an admin of Nawah Dev I see who wrote it.
    const dev = db.list(conv(db, "ch_dev"), null, 50).find((m) => m.channelId !== null)!
    assert.isTrue(dev.authorId.startsWith("p_"))
  })

  it("subscribers comment when comments are on; never a comment on a comment", () => {
    const { db, ch } = fresh()
    const root = db.list(conv(db, "ch_tech"), null, 50).at(-1)!
    const c = send(db, "ch_tech", "Nice", { threadRootId: root.id })
    assert.strictEqual(c.channelId, null)
    ch.channels.set("ch_tech", { ...ch.get("ch_tech"), comments: false })
    throwsTag(() => send(db, "ch_tech", "again", { threadRootId: root.id }), "Forbidden")
  })

  it("members of a linked Group read and comment without subscribing", () => {
    const { db, ch } = fresh()
    ch.members.get("ch_dev")!.delete("p_ali")
    ch.channels.set("ch_dev", { ...ch.get("ch_dev"), visibility: "private", handle: null })
    assert.isTrue(ch.canRead("ch_dev"))
    const root = db.list(conv(db, "ch_dev"), null, 50).at(-1)!
    assert.strictEqual(send(db, "ch_dev", "From the Group", { threadRootId: root.id }).body, "From the Group")
    ch.links.splice(0)
    assert.isFalse(ch.canRead("ch_dev"))
  })

  it("the owner can't leave; a subscriber leaves and the count goes down", () => {
    const { ch, events } = fresh()
    throwsTag(() => ch.leave("ch_dev"), "Invalid")
    const before = ch.get("ch_tech").subscriberCount
    ch.leave("ch_tech")
    assert.strictEqual(ch.get("ch_tech").subscriberCount, before - 1)
    assert.isTrue(events.some((e) => e._tag === "ChannelRemoved" && e.channelId === "ch_tech"))
  })

  it("the subscriber list is for admins only", () => {
    const { ch } = fresh()
    assert.isTrue(ch.subscribers("ch_dev", null, 50)[0]!.role === "owner")
    throwsTag(() => ch.subscribers("ch_tech", null, 50), "Forbidden")
  })

  it("joins a public channel by id, a private one only by invite", () => {
    const { ch } = fresh()
    const row = ch.join({ channelId: "ch_design", code: null, showIn: "feed", topics: ["ui"] })
    assert.strictEqual(row.membership!.showIn, "feed")
    assert.deepStrictEqual(row.membership!.topics, ["ui"])
    assert.strictEqual(ch.resolve("designweekly").channel.id, "ch_design")
    ch.leave("ch_family")
    throwsTag(() => ch.join({ channelId: "ch_family", code: null, showIn: "chats", topics: null }), "Forbidden")
    throwsTag(() => ch.resolve("nope"), "NotFound")
    assert.strictEqual(ch.previewInvite("family-join").posts.length, 0)
    assert.strictEqual(
      ch.join({ channelId: null, code: "family-join", showIn: "both", topics: null }).channel.id,
      "ch_family",
    )
  })

  it("topics I don't follow are never unread, and the Feed skips them", () => {
    const { db, ch } = fresh()
    // Hussein, an admin of Nawah Dev, posts in Jobs and in Tips.
    const post = (body: string, topic: string) => {
      const m = db.insertMessage({ conversationId: conv(db, "ch_dev"), authorId: "p_hussein", body })
      const list = db.messages.get(conv(db, "ch_dev"))!
      list[list.length - 1] = { ...m, channelId: "ch_dev" as never, tags: [topic] }
    }
    ch.members.get("ch_dev")!.get("p_ali")!.role = "subscriber"
    ch.setMembership("ch_dev", "feed", ["tips"])
    post("a job", "jobs")
    post("a tip", "tips")
    assert.strictEqual(ch.row("ch_dev").unreadPosts, 1)
    const feed = ch.feed({ folderId: null, channelId: null, before: null, limit: 100 })
    assert.isTrue(feed.some((m) => m.body === "a tip"))
    assert.isFalse(feed.some((m) => m.body === "a job"))
    // One channel's Feed shows every topic.
    const one = ch.feed({ folderId: null, channelId: "ch_dev", before: null, limit: 100 })
    assert.isTrue(one.some((m) => m.body === "a job"))
  })

  it("the Feed takes channels set to Feed or Both, newest first, and pages by cursor", () => {
    const { ch } = fresh()
    const all = ch.feed({ folderId: null, channelId: null, before: null, limit: 100 })
    assert.isFalse(all.some((m) => m.channelId === "ch_family"))
    for (let i = 1; i < all.length; i++) assert.isTrue(all[i - 1]!.createdAt >= all[i]!.createdAt)
    const page = ch.feed({ folderId: null, channelId: null, before: null, limit: 3 })
    const last = page.at(-1)!
    const next = ch.feed({
      folderId: null,
      channelId: null,
      before: { createdAt: last.createdAt, id: last.id },
      limit: 3,
    })
    assert.strictEqual(next[0]!.id, all[3]!.id)
    // The Tech folder: Tech Daily whole, Nawah Dev only Releases and Tips.
    const tech = ch.feed({ folderId: "fo_tech", channelId: null, before: null, limit: 100 })
    assert.isFalse(tech.some((m) => m.tags[0] === "jobs"))
    assert.isTrue(tech.some((m) => m.channelId === "ch_tech"))
  })

  it("saved posts: seeded, idempotent, last saved first, paged, with the event", () => {
    let now = 10_000_000_000
    const db = new FakeDb(() => now)
    db.delay = 0
    const events: Array<LiveEvent> = []
    db.listen((e) => events.push(e))
    const ch = db.channels
    const seeded = ch.savedIds()
    assert.strictEqual(seeded.length, 2)
    for (const s of ch.savedPosts(null, 10)) assert.strictEqual(s.message.channelId, "ch_tech")
    const post = send(db, "ch_dev", "Save me")
    now += 1000
    ch.setSaved(post.id, true)
    now += 1000
    ch.setSaved(post.id, true)
    const all = ch.savedPosts(null, 10)
    assert.deepStrictEqual(ch.savedIds(), [post.id, ...seeded])
    assert.strictEqual(all[0]!.savedAt, 10_000_001_000)
    assert.isTrue(events.some((e) => e._tag === "SavedPostChanged" && e.messageId === post.id && e.saved))
    const page = ch.savedPosts(null, 2)
    const last = page[1]!
    assert.deepStrictEqual(ch.savedPosts({ savedAt: last.savedAt, id: last.message.id }, 2), all.slice(2))
    ch.setSaved(post.id, false)
    ch.setSaved(post.id, false)
    assert.deepStrictEqual(ch.savedIds(), seeded)
    assert.isTrue(events.some((e) => e._tag === "SavedPostChanged" && e.messageId === post.id && !e.saved))
  })

  it("only a readable channel post is saved; leaving a private channel hides its saved posts", () => {
    const { db, ch } = fresh()
    const seeded = ch.savedIds()
    const root = db.list(conv(db, "ch_tech"), null, 50).at(-1)!
    const comment = send(db, "ch_tech", "Nice", { threadRootId: root.id })
    throwsTag(() => ch.setSaved(comment.id, true), "NotFound")
    const chat = db.insertMessage({ conversationId: db.openChat("p_hassan").id, authorId: "p_ali", body: "hi" })
    throwsTag(() => ch.setSaved(chat.id, true), "NotFound")
    const secret = db.list(conv(db, "ch_family"), null, 50).at(-1)!
    ch.setSaved(secret.id, true)
    ch.leave("ch_family")
    assert.deepStrictEqual(ch.savedIds(), seeded)
    assert.strictEqual(ch.savedPosts(null, 1)[0]!.message.id, seeded[0])
    throwsTag(() => ch.setSaved(secret.id, true), "NotFound")
    // Through a link alone, only the link's topics.
    const jobs = db.list(conv(db, "ch_dev"), null, 50).find((m) => m.tags[0] === "jobs")!
    ch.members.get("ch_dev")!.delete("p_ali")
    ch.channels.set("ch_dev", { ...ch.get("ch_dev"), visibility: "private", handle: null })
    ch.setSaved(jobs.id, true)
    ch.links[0]!.topicIds = ["tips"]
    assert.deepStrictEqual(ch.savedIds(), seeded)
    throwsTag(() => ch.setSaved(jobs.id, true), "NotFound")
  })

  it("links need ManageRooms; Group info lists the link", () => {
    const { db, ch, events } = fresh()
    assert.strictEqual(db.groupInfo("g_team").channelLinks[0]!.channelId, "ch_dev")
    ch.link({ channelId: "ch_tech", groupId: "g_team", sectionId: null, topicIds: null })
    assert.isTrue(events.some((e) => e._tag === "GroupChanged" && e.channelLinks.length === 2))
    ch.unlink("ch_tech", "g_team")
    assert.strictEqual(db.groupInfo("g_team").channelLinks.length, 1)
  })

  it("admins set topics; removed ones leave their posts without one; posts move between topics", () => {
    const { db, ch } = fresh()
    const jobs = db.list(conv(db, "ch_dev"), null, 50).find((m) => m.tags[0] === "jobs")!
    ch.setTopics(
      "ch_dev",
      ch.get("ch_dev").topics.filter((t) => t.id !== "jobs"),
    )
    assert.deepStrictEqual(db.find(jobs.id)!.tags, [])
    assert.deepStrictEqual(ch.setPostTopic(jobs.id, "tips").tags, ["tips"])
    throwsTag(() => ch.setTopics("ch_tech", []), "Forbidden")
  })

  it("a public channel needs a free handle", () => {
    const { ch } = fresh()
    throwsTag(() => ch.create({ name: "X", handle: null, about: null, visibility: "public" }), "Invalid")
    throwsTag(() => ch.create({ name: "X", handle: "ali", about: null, visibility: "public" }), "Conflict")
    const row = ch.create({ name: "Notes", handle: null, about: null, visibility: "private" })
    assert.strictEqual(row.membership!.role, "owner")
    assert.strictEqual(row.membership!.showIn, ch.prefs.defaultShowIn)
  })

  it("reading a channel counts my views and clears its unread posts", () => {
    const { db, ch } = fresh()
    const c = conv(db, "ch_tech")
    const last = db.list(c, null, 50).at(-1)!
    db.markRead(c, last.seq)
    assert.strictEqual(ch.row("ch_tech").unreadPosts, 0)
    assert.strictEqual(db.list(c, null, 50).at(-1)!.views, (ch.views.get(last.id) ?? 0) + 1)
  })

  it("Feed prefs are kept and pushed", () => {
    const { ch, events } = fresh()
    ch.setPrefs({ ...ch.prefs, tab: "hidden" })
    assert.isTrue(events.some((e) => e._tag === "FeedPrefsChanged" && e.prefs.tab === "hidden"))
  })

  it("its admins delete anybody's comment; a subscriber only their own", () => {
    const { db } = fresh()
    const comments = (channelId: string) =>
      [...db.messages.values()]
        .flat()
        .filter(
          (m) =>
            m.conversationId === conv(db, channelId) && m.threadRootId !== null && (m.authorId as string) !== "p_ali",
        )
    const [mine, theirs] = [comments("ch_dev")[0]!, comments("ch_tech")[0]!]
    db.delete(mine.id)
    assert.isNotNull(comments("ch_dev").find((m) => m.id === mine.id)!.deletedAt)
    throwsTag(() => db.delete(theirs.id), "Forbidden")
  })
})

describe("before I delete my account", () => {
  it("what I own with others needs a new owner; handing a Channel over makes me a subscriber", () => {
    const db = new FakeDb()
    const { channel } = db.channels.create({ name: "Mine", handle: null, about: null, visibility: "private" })
    assert.deepInclude(db.deletionPlan().goes, { kind: "channel", id: channel.id, name: "Mine" })
    db.channels.members.get(channel.id)!.set("p_hussein", {
      role: "subscriber",
      showIn: "both",
      topics: null,
      mutedUntil: null,
      joinedAt: 1,
    })
    assert.deepInclude(db.deletionPlan().handOver, { kind: "channel", id: channel.id, name: "Mine" })
    assert.strictEqual(db.channels.transferOwnership(channel.id, "p_hussein").membership?.role, "subscriber")
    throwsTag(() => db.channels.transferOwnership(channel.id, "p_ali"), "Forbidden")
    const { handOver, goes } = db.deletionPlan()
    assert.notInclude(
      [...handOver, ...goes].map((o) => o.id),
      channel.id,
    )
  })
})
