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
  chatsChannelRows,
  effectiveShowIn,
  feedFolders,
  feedSources,
  feedTabShown,
  feedUnread,
  filterFeed,
  groupFeed,
  isChannelAuthored,
  markChannelRead,
  postTopic,
  removeChannel,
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
  it("groupFeed shows two posts of a channel in a row, then + N more", () => {
    const a = [post("a"), post("a"), post("a"), post("a")]
    const b = [post("b")]
    const items = groupFeed([...a, ...b, post("a")], () => false)
    assert.deepStrictEqual(
      items.map((i) =>
        i._tag === "more" ? `more:${i.channelId}:${i.count}` : i._tag === "post" ? i.post.channelId : i._tag,
      ),
      ["a", "a", "more:a:2", "b", "a"],
    )
  })

  it("groupFeed puts You're caught up before the first read post, only after unread ones", () => {
    const posts = [post("a"), post("b"), post("a"), post("b")]
    const unread = new Set([posts[0]!.id, posts[1]!.id])
    const items = groupFeed(posts, (m) => unread.has(m.id))
    assert.deepStrictEqual(
      items.map((i) => i._tag),
      ["post", "post", "caughtUp", "post", "post"],
    )
    assert.isFalse(groupFeed(posts, () => false).some((i) => i._tag === "caughtUp"))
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

  it("reading a channel on this device clears its unread count", () => {
    const r = { ...row("a", { unread: 3 }), lastPost: post("a") }
    const s = markChannelRead(storeWith(r), "c_a", r.lastPost.seq)
    assert.strictEqual(s.channels["a"]!.unreadPosts, 0)
  })

  it("filters, topics and the channel as author", () => {
    const withMedia = post("a", { content: { _tag: "media", items: [] } })
    const commented = post("a", { replyCount: 2, tags: ["rel"] })
    const s = storeWith(row("a"))
    assert.deepStrictEqual(filterFeed(s, [withMedia, commented], "media"), [withMedia])
    assert.deepStrictEqual(filterFeed(s, [withMedia, commented], "comments"), [commented])
    assert.strictEqual(postTopic(s.channels["a"]!.channel, commented)!.name, "Releases")
    assert.isTrue(isChannelAuthored(commented))
    assert.isFalse(isChannelAuthored({ ...commented, authorId: "p_ali" as never }))
  })
})
