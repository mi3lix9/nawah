import {
  type ChannelRow,
  DEFAULT_FEED_PREFS,
  type Folder,
  MESSAGE_AGENT_DEFAULTS,
  type Message,
} from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  applyFeedPage,
  applyFeedPost,
  applySaved,
  applySavedPage,
  chatsChannelRows,
  effectiveShowIn,
  feedFolders,
  feedSources,
  feedTabShown,
  feedUnread,
  feedMark,
  feedRuns,
  isChannelAuthored,
  isSaved,
  markChannelRead,
  postTopic,
  postUnread,
  removeChannel,
  SAVED_FEED,
  seenUpTo,
  splitFeed,
  upsertChannel,
} from "./channels.ts"
import { emptyDraft } from "./folders.ts"
import { applyLive } from "./live.ts"
import { emptyStore, type Store } from "./store.ts"

let n = 0
const post = (channelId: string, over: Partial<Message> = {}): Message => {
  n += 1
  return {
    ...MESSAGE_AGENT_DEFAULTS,
    id: `m_${String(n).padStart(4, "0")}` as Message["id"],
    conversationId: `c_${channelId}` as Message["conversationId"],
    seq: n,
    authorId: channelId as never,
    kind: "text",
    body: `post ${n}`,
    threadRootId: null,
    alsoSentToRoom: false,
    replyTo: null,
    forwardedFromName: null,
    deciderId: null,
    mentions: [],
    stickers: [],
    reactions: [],
    replyCount: 0,
    lastReplyAt: null,
    threadTitle: null,
    tags: [],
    channelId: channelId as never,
    signature: null,
    views: 0,
    threadClosedAt: null,
    threadClosedBy: null,
    botTurnId: null,
    ref: null,
    streaming: false,
    content: null,
    story: null,
    pinnedAt: null,
    pinnedBy: null,
    linkPreview: null,
    pageImages: [],
    editedAt: null,
    deletedAt: null,
    createdAt: 1_000 + n,
    ...over,
  }
}

const row = (id: string, over: { showIn?: "chats" | "feed" | "both" | null; unread?: number; last?: number } = {}) =>
  ({
    channel: {
      id: id as never,
      conversationId: `c_${id}` as never,
      name: id,
      handle: null,
      about: null,
      photoUpdatedAt: null,
      visibility: "public",
      signPosts: false,
      comments: true,
      topics: [{ id: "rel", name: "Releases", emoji: "🚀" }],
      subscriberCount: 3,
      createdAt: over.last ?? 0,
    },
    membership:
      over.showIn === null
        ? null
        : { role: "subscriber", showIn: over.showIn ?? "both", topics: null, mutedUntil: null, joinedAt: 0 },
    lastPost: null,
    unreadPosts: over.unread ?? 0,
    lastReadSeq: 0,
  }) satisfies ChannelRow

const storeWith = (...rows: ReadonlyArray<ChannelRow>): Store =>
  rows.reduce((s, r) => upsertChannel(s, r), { ...emptyStore })

describe("channels", () => {
  it("feedRuns puts a channel's posts in a row together", () => {
    const runs = feedRuns([post("a"), post("a"), post("b"), post("a")])
    assert.deepStrictEqual(
      runs.map((r) => `${r[0]!.channelId}:${r.length}`),
      ["a:2", "b:1", "a:1"],
    )
  })

  it("splitFeed keeps what was new above the place I left off, also after I read it", () => {
    const [a1, b1, a2, b2] = [post("a"), post("b"), post("a"), post("b")]
    const newestFirst = [b2, a2, b1, a1]
    let s = storeWith({ ...row("a"), lastReadSeq: a1.seq }, { ...row("b"), lastReadSeq: b2.seq, lastPost: b2 })
    const mark = feedMark(s, newestFirst)
    assert.deepStrictEqual(splitFeed(newestFirst, mark), { fresh: [a2], older: [b2, b1, a1] })
    s = markChannelRead(s, "c_a", a2.seq)
    assert.isFalse(postUnread(s, a2))
    // One that arrives now is new; an older page's unread post still goes below.
    const live = post("b")
    const paged = post("a", { seq: a2.seq + 100, createdAt: a1.createdAt - 1 })
    assert.deepStrictEqual(splitFeed([live, ...newestFirst, paged], mark), {
      fresh: [live, a2],
      older: [b2, b1, a1, paged],
    })
  })

  it("seenUpTo moves the read mark past seen posts, up to the first unseen one", () => {
    const [a1, a2, a3, b1] = [post("a"), post("a"), post("a"), post("b")]
    const s = storeWith({ ...row("a"), lastReadSeq: a1.seq - 1 }, { ...row("b"), lastReadSeq: 0 })
    const posts = [b1, a3, a2, a1]
    assert.strictEqual(seenUpTo(s, posts, "a", new Set([a1.id, a2.id])), a2.seq)
    assert.strictEqual(seenUpTo(s, posts, "a", new Set([a1.id, a3.id])), a1.seq)
    assert.isNull(seenUpTo(s, posts, "a", new Set([a3.id, b1.id])))
  })

  it("saved posts: newest save first, live changes, nothing on an older server", () => {
    let s: Store = { ...emptyStore, savedPosts: ["m1"] }
    s = applyLive(s, { _tag: "SavedPostChanged", messageId: "m2" as never, saved: true }, { openConversationId: null })
    assert.deepStrictEqual(s.savedPosts, ["m2", "m1"])
    s = applyLive(s, { _tag: "SavedPostChanged", messageId: "m1" as never, saved: false }, { openConversationId: null })
    assert.deepStrictEqual(s.savedPosts, ["m2"])
    assert.isTrue(isSaved(s, "m2"))
    assert.isNull(applySaved(emptyStore, "m1", true).savedPosts)
    // Pages keep the order they were saved in, not the posts' own.
    const [old, recent] = [post("a"), post("a")]
    s = applySavedPage(applySavedPage(s, [old], true), [old, recent], false)
    assert.deepStrictEqual(s.feed[SAVED_FEED], [old, recent])
  })

  it("Chats takes channels set to Chats or Both; with the Feed tab hidden, all of them", () => {
    let s = storeWith(
      row("chats", { showIn: "chats", last: 3 }),
      row("feed", { showIn: "feed" }),
      row("both", { showIn: "both", last: 5 }),
    )
    assert.deepStrictEqual(
      chatsChannelRows(s, null, 0).map((r) => r.channel.id),
      ["both", "chats"],
    )
    assert.deepStrictEqual(
      feedSources(s, null)
        .map((r) => r.channel.id)
        .sort(),
      ["both", "feed"],
    )
    s = { ...s, feedPrefs: { ...DEFAULT_FEED_PREFS, tab: "hidden" } }
    assert.isFalse(feedTabShown(s))
    assert.strictEqual(chatsChannelRows(s, null, 0).length, 3)
    assert.strictEqual(effectiveShowIn(s, s.channels["feed"]!), "chats")
  })

  it("the Feed tab shows on auto once I subscribe", () => {
    assert.isFalse(feedTabShown(emptyStore))
    assert.isTrue(feedTabShown(storeWith(row("a"))))
    assert.isTrue(feedTabShown({ ...emptyStore, feedPrefs: { ...DEFAULT_FEED_PREFS, tab: "shown" } }))
  })

  it("folders with channels are Feed tabs and narrow both lists", () => {
    const folder: Folder = {
      ...emptyDraft("Tech"),
      id: "fo_t" as never,
      channels: [{ channelId: "b" as never, topicIds: null }],
    }
    const s: Store = {
      ...storeWith(row("a", { showIn: "both" }), row("b", { showIn: "both", unread: 2 })),
      folders: { folders: [folder, { ...emptyDraft("Work"), id: "fo_w" as never }], pinned: [] },
    }
    assert.deepStrictEqual(
      feedFolders(s).map((f) => f.name),
      ["Tech"],
    )
    assert.deepStrictEqual(
      feedSources(s, "fo_t").map((r) => r.channel.id),
      ["b"],
    )
    assert.deepStrictEqual(
      chatsChannelRows(s, "fo_t", 0).map((r) => r.channel.id),
      ["b"],
    )
    assert.strictEqual(feedUnread(s, null, 0), 2)
  })

  it("a peek becomes mine on join and goes on leave", () => {
    let s = upsertChannel(emptyStore, row("a", { showIn: null }))
    assert.isDefined(s.channelPeeks["a"])
    s = upsertChannel(s, row("a"))
    assert.isUndefined(s.channelPeeks["a"])
    assert.isDefined(s.channels["a"])
    s = applyLive(s, { _tag: "ChannelRemoved", channelId: "a" as never }, { openConversationId: null })
    assert.isUndefined(s.channels["a"])
    assert.deepStrictEqual(removeChannel(s, "zzz"), s)
  })

  it("live posts join All and their channel's list; edits swap in place", () => {
    let s = storeWith(row("a", { showIn: "feed" }), row("c", { showIn: "chats" }))
    const first = post("a")
    s = applyFeedPage(s, "all", [first], true)
    s = applyFeedPage(s, "c:c", [], true)
    const fresh = post("a")
    s = applyLive(s, { _tag: "MessageUpserted", message: fresh }, { openConversationId: null })
    assert.deepStrictEqual(
      s.feed["all"]!.map((m) => m.id),
      [fresh.id, first.id],
    )
    // A Chats-only channel's post doesn't go to All.
    s = applyFeedPost(s, post("c"))
    assert.strictEqual(s.feed["all"]!.length, 2)
    assert.strictEqual(s.feed["c:c"]!.length, 1)
    s = applyFeedPost(s, { ...first, body: "edited" })
    assert.strictEqual(s.feed["all"]![1]!.body, "edited")
  })

  it("a first page keeps the older posts it reaches, and drops them when there would be a gap", () => {
    const [p1, p2, p3, p4] = [post("a"), post("a"), post("a"), post("a")]
    let s = applyFeedPage(emptyStore, "all", [p2, p1], true)
    s = applyFeedPage(s, "all", [p3, p2], true)
    assert.deepStrictEqual(s.feed["all"], [p3, p2, p1])
    assert.deepStrictEqual(applyFeedPage(s, "all", [p4], true).feed["all"], [p4])
  })

  it("reading a channel on this device clears its unread count", () => {
    const r = { ...row("a", { unread: 3 }), lastPost: post("a") }
    const s = markChannelRead(storeWith(r), "c_a", r.lastPost.seq)
    assert.strictEqual(s.channels["a"]!.unreadPosts, 0)
  })

  it("topics and the channel as author", () => {
    const commented = post("a", { replyCount: 2, tags: ["rel"] })
    const s = storeWith(row("a"))
    assert.strictEqual(postTopic(s.channels["a"]!.channel, commented)!.name, "Releases")
    assert.isTrue(isChannelAuthored(commented))
    assert.isFalse(isChannelAuthored({ ...commented, authorId: "p_ali" as never }))
  })
})
