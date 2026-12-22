import { Schema } from "effect"
import { BotWithStatus } from "./bot.ts"
import { MutedUntil } from "./folders.ts"
import { RoomTagName } from "./group.ts"
import { ChannelId, ConversationId, GroupId, MemberId, MessageId, Millis, SectionId } from "./ids.ts"
import { Message } from "./message.ts"
import { PersonWithStatus } from "./person.ts"

// Channels: one-to-many posts that people subscribe to (Telegram channels, owner decisions 2026-12-20).
// Nawah's changes: comments are threads on the post (no linked discussion group), a channel can be linked into
// any number of Groups where it shows as a read-only room, subscribers can follow only some topics, and each
// channel shows in Chats, in the Feed tab, or both.

export const ChannelName = Schema.String.check(Schema.isPattern(/^[^\p{C}\s](?:[^\p{C}]{0,78}[^\p{C}\s])?$/u))
export const ChannelAbout = Schema.String.check(Schema.isMaxLength(255))
/** A public channel's @handle: the same rules and the same namespace as people's and Bots' handles. */
export const ChannelHandle = Schema.String.check(Schema.isPattern(/^[a-z0-9_]{3,30}$/))

/** `public`: anyone can find it by @handle and read it before joining. `private`: only by invite link. */
export const ChannelVisibility = Schema.Literals(["public", "private"])
export type ChannelVisibility = typeof ChannelVisibility.Type

/**
 * A topic sorts posts (Releases, Tips, Jobs). It uses the forum tag's rules (`RoomTagName`), plus an emoji. A post
 * has at most one topic: its id is the single entry of `Message.tags`. A channel starts with no topics.
 */
export const ChannelTopic = Schema.Struct({
  id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  name: RoomTagName,
  emoji: Schema.NullOr(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16))),
})
export type ChannelTopic = typeof ChannelTopic.Type
export const MAX_CHANNEL_TOPICS = 20

export const Channel = Schema.Struct({
  id: ChannelId,
  /** The channel's conversation: posts are its root messages, comments are threads on them. */
  conversationId: ConversationId,
  name: ChannelName,
  handle: Schema.NullOr(ChannelHandle),
  about: Schema.NullOr(ChannelAbout),
  /** When the photo last changed, null without one; the cache key for `channels.photo`. */
  photoUpdatedAt: Schema.NullOr(Millis),
  visibility: ChannelVisibility,
  /** Show the posting admin's name under each post. Off: posts show only the channel. */
  signPosts: Schema.Boolean,
  /** Comments open on posts (for subscribers and members of linked Groups). */
  comments: Schema.Boolean,
  /** In order. Empty: no topic UI at all. */
  topics: Schema.Array(ChannelTopic),
  subscriberCount: Schema.Number,
  createdAt: Millis,
})
export type Channel = typeof Channel.Type

/** `owner` (one, the creator), `admin` (posts, edits, manages; a Bot can be one), `subscriber` (reads, comments). */
export const ChannelRole = Schema.Literals(["owner", "admin", "subscriber"])
export type ChannelRole = typeof ChannelRole.Type
export const isChannelAdmin = (role: ChannelRole | null | undefined): boolean => role === "owner" || role === "admin"

/** Where the channel shows for me: as a row in Chats, in the Feed tab, or both. */
export const ChannelShowIn = Schema.Literals(["chats", "feed", "both"])
export type ChannelShowIn = typeof ChannelShowIn.Type
export const showsInChats = (s: ChannelShowIn) => s !== "feed"
export const showsInFeed = (s: ChannelShowIn) => s !== "chats"

/** My subscription. */
export const ChannelMembership = Schema.Struct({
  role: ChannelRole,
  showIn: ChannelShowIn,
  /** Topic ids I follow; null follows every topic, new ones included. Posts in other topics stay readable but are never unread. */
  topics: Schema.NullOr(Schema.Array(Schema.String).check(Schema.isMaxLength(MAX_CHANNEL_TOPICS))),
  mutedUntil: MutedUntil,
  joinedAt: Millis,
})
export type ChannelMembership = typeof ChannelMembership.Type

/** One channel as my lists show it (Chats, Feed, the Group rooms sidebar for a linked one). */
export const ChannelRow = Schema.Struct({
  channel: Channel,
  /** Null when I read it without subscribing (a public preview, or through a linked Group). */
  membership: Schema.NullOr(ChannelMembership),
  /** The newest post in a topic I follow. */
  lastPost: Schema.NullOr(Message),
  /** Posts past my read mark in topics I follow (counts posts, unlike chats; shown grey, the Feed tab shows a dot). */
  unreadPosts: Schema.Number,
  lastReadSeq: Schema.Number,
})
export type ChannelRow = typeof ChannelRow.Type

/**
 * A channel shown inside a Group as a read-only room (📢). Members read it and comment there without subscribing.
 * `topicIds` null shows every topic.
 */
export const ChannelLink = Schema.Struct({
  channelId: ChannelId,
  groupId: GroupId,
  sectionId: Schema.NullOr(SectionId),
  position: Schema.Number,
  topicIds: Schema.NullOr(Schema.Array(Schema.String).check(Schema.isMaxLength(MAX_CHANNEL_TOPICS))),
  /** The channel as members of the Group see it (name, photo, topics). */
  channel: Channel,
})
export type ChannelLink = typeof ChannelLink.Type

/** A channel I'm not in yet, from an @handle or an invite link. */
export const ChannelPreview = Schema.Struct({
  channel: Channel,
  /** The newest posts (public channels only; empty for an invite to a private one). */
  posts: Schema.Array(Message),
})
export type ChannelPreview = typeof ChannelPreview.Type

/** A subscriber or admin, for the admins' People list. Subscribers never see this list. */
export const ChannelSubscriber = Schema.Struct({
  memberId: MemberId,
  role: ChannelRole,
  joinedAt: Millis,
  person: Schema.NullOr(PersonWithStatus),
  bot: Schema.NullOr(BotWithStatus),
})
export type ChannelSubscriber = typeof ChannelSubscriber.Type

/** My Feed settings (Settings › Feed), kept per account on the server. */
export const FeedPrefs = Schema.Struct({
  /** `auto` shows the Feed tab once I subscribe to my first channel. */
  tab: Schema.Literals(["auto", "shown", "hidden"]),
  /** Preselected in the "Show it in" sheet when I join a channel. */
  defaultShowIn: ChannelShowIn,
  /** Ask "Show it in" on every join; off uses `defaultShowIn` silently. */
  askOnJoin: Schema.Boolean,
  view: Schema.Literals(["posts", "channels"]),
  markReadOnScroll: Schema.Boolean,
})
export type FeedPrefs = typeof FeedPrefs.Type
export const DEFAULT_FEED_PREFS: FeedPrefs = {
  tab: "auto",
  defaultShowIn: "feed",
  askOnJoin: true,
  view: "posts",
  markReadOnScroll: true,
}
/** The Feed stream shows at most this many posts per channel in a row, then "+ N more". */
export const FEED_POSTS_PER_CHANNEL = 2

/** Where a page of `feed.posts` stops: the last post shown. */
export const FeedCursor = Schema.Struct({ createdAt: Millis, id: MessageId })
export type FeedCursor = typeof FeedCursor.Type

/** A channel post I saved to read later. Private to me; it leaves the list when I can no longer read the channel. */
export const SavedPost = Schema.Struct({ message: Message, savedAt: Millis })
export type SavedPost = typeof SavedPost.Type
/** Where a page of `feed.saved` stops: the last saved post shown. */
export const SavedCursor = Schema.Struct({ savedAt: Millis, id: MessageId })
export type SavedCursor = typeof SavedCursor.Type
