import { Effect, Schema } from "effect"
import { MessageAgentFields } from "./agents.ts"
import { Content } from "./content.ts"
import { LinkPreview } from "./link.ts"
import { MAX_POST_TAGS } from "./group.ts"
import { MutedUntil } from "./folders.ts"
import { ChannelId, ConversationId, MemberId, MessageId, Millis, TurnId } from "./ids.ts"
import { PageImage } from "./pageImages.ts"
import { MessageStoryField } from "./story.ts"
import { MessageStickersField, ReactionStickerField } from "./sticker.ts"

export const MAX_BODY = 8000

export const MessageBody = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_BODY))
/** A caption: may be empty when the message has content. */
export const MessageCaption = Schema.String.check(Schema.isMaxLength(MAX_BODY))

/** A mention resolved at send time: `@handle` at [start, end) in the body. */
/** A thread's name: set by a member (`threads.rename`) or, for a Bot's thread, by T3 Code's generated title. */
export const ThreadTitle = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120))

export const Mention = Schema.Struct({
  memberId: MemberId,
  start: Schema.Number,
  end: Schema.Number,
})
export type Mention = typeof Mention.Type

export const Reaction = Schema.Struct({
  emoji: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16)),
  memberIds: Schema.Array(MemberId),
  /** A sticker reaction; `emoji` is then its fallback (what older clients show). Null for an emoji, and from older servers. */
  sticker: ReactionStickerField,
})
export type Reaction = typeof Reaction.Type

/** "bot-html": a page a Bot rendered; `body` is the HTML source and `ref` its title. Never rendered in the app's DOM. */
export const MessageKind = Schema.Literals([
  "text",
  "bot-reply",
  "bot-step",
  "bot-html",
  "approval",
  "system",
  "bot-request",
])
export type MessageKind = typeof MessageKind.Type

/** The message a reply quotes, as it is when the reply is read. */
export const ReplyTo = Schema.Struct({
  id: MessageId,
  authorId: MemberId,
  /** The quoted body's first REPLY_EXCERPT characters; "" once it is deleted. */
  excerpt: Schema.String,
  deleted: Schema.Boolean,
})
export type ReplyTo = typeof ReplyTo.Type
export const REPLY_EXCERPT = 200

export const Message = Schema.Struct({
  id: MessageId,
  conversationId: ConversationId,
  /** Gapless per conversation, starting at 1. */
  seq: Schema.Number,
  authorId: MemberId,
  kind: MessageKind,
  /** Empty while a Bot reply is still streaming, and after delete. */
  body: Schema.String,
  threadRootId: Schema.NullOr(MessageId),
  alsoSentToRoom: Schema.Boolean,
  /** A reply to one message, quoted above the body, in the same flow (main flow or one thread). */
  replyTo: Schema.NullOr(ReplyTo),
  /** A forwarded copy's original author ("Forwarded from …"); null when forwarded with the sender hidden. Missing from older servers. */
  forwardedFrom: Schema.optionalKey(Schema.NullOr(MemberId)),
  /**
   * Set when the original author's "Forwards" privacy hid the link to their profile from whoever forwarded it:
   * `forwardedFrom` is then null and this is the name to show ("Forwarded from Ann"), with no link.
   */
  forwardedFromName: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** On an `approval` card: who decides it (the asker on their own computer, else the Bot's owner). Null elsewhere and from older servers. */
  deciderId: Schema.NullOr(MemberId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** Media, location, contact, poll or to-do list; `body` is then its caption. Null after delete, and from older servers. */
  content: Schema.NullOr(Content).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** The page its link points to (title, description, image); null when it has none, it was removed, and from older servers. */
  linkPreview: Schema.NullOr(LinkPreview).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /**
   * On a "bot-html" page: the remote images in its source, fetched by the server, for the app to put in (`findPageImages`).
   * Null while the server is still fetching them, a moment after the page is posted. Empty elsewhere and from older servers.
   */
  pageImages: Schema.NullOr(Schema.Array(PageImage)).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  /** A reply or reaction to a story, quoted above the body. Null otherwise, and from older servers. */
  story: MessageStoryField,
  mentions: Schema.Array(Mention),
  /** Stickers inside the body, each over its fallback emoji. Exactly one covering the whole body: shown big. Empty from older servers. */
  stickers: MessageStickersField,
  reactions: Schema.Array(Reaction),
  /** For a thread root: replies and the last reply time. */
  replyCount: Schema.Number,
  lastReplyAt: Schema.NullOr(Millis),
  /** For a thread root: the thread's name; null shows the root's first line. */
  threadTitle: Schema.NullOr(ThreadTitle),
  /** A forum Post's tags (ids of its room's `tags`); empty elsewhere and from older servers. */
  tags: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  /**
   * Set on a channel's posts (root messages of its conversation). Its readers see the channel as the author: when the
   * post is unsigned, `authorId` is the channel id for everyone but the channel's admins.
   */
  channelId: Schema.NullOr(ChannelId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** A signed channel post's author name ("Ali"); null when unsigned, elsewhere, and from older servers. */
  signature: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** A channel post's views: distinct people whose read mark passed it. Null elsewhere and from older servers. */
  views: Schema.NullOr(Schema.Number).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** For a thread root: when the thread was closed and by whom; null while it is open. */
  threadClosedAt: Schema.NullOr(Millis),
  threadClosedBy: Schema.NullOr(MemberId),
  /** Set on kind "bot-reply" and "bot-step"; "approval" messages carry an ApprovalId in `ref`. */
  botTurnId: Schema.NullOr(TurnId),
  ref: Schema.NullOr(Schema.String),
  streaming: Schema.Boolean,
  editedAt: Schema.NullOr(Millis),
  deletedAt: Schema.NullOr(Millis),
  createdAt: Millis,
  /**
   * When and by whom the message was pinned for everyone (see PinnedMessage); null if not. A "for me only" pin never
   * shows here. Null too from older servers.
   */
  pinnedAt: Schema.NullOr(Millis).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  pinnedBy: Schema.NullOr(MemberId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /**
   * I deleted it only for me (`messages.hide`): take it off every list. Sent to my own devices alone, already emptied and
   * with `deletedAt` set, so an app that doesn't know this field drops it like any deleted message. False from older servers.
   */
  hidden: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  /** Visibility, Connections, team handoffs, automations, Thread owner (specs/bot-platform/SPEC.md). */
  ...MessageAgentFields,
})
export type Message = typeof Message.Type

/**
 * A thread as the Threads list and the rooms sidebar show it: its root, whether it has replies I haven't read,
 * and whether I follow it (Discord-style: posting in it or being @mentioned there follows it; only followed
 * threads show in the sidebar and count as unread).
 */
export const ThreadSummary = Schema.Struct({
  root: Message,
  unread: Schema.Boolean,
  subscribed: Schema.Boolean,
  /** This thread muted for me until then (`chats.mute`); null when not muted. */
  mutedUntil: MutedUntil,
})
export type ThreadSummary = typeof ThreadSummary.Type

/** A forum Post's title and tags, sent with its root message. */
export const NewPost = Schema.Struct({
  title: ThreadTitle,
  tagIds: Schema.Array(Schema.String).check(Schema.isMaxLength(MAX_POST_TAGS)),
})
export type NewPost = typeof NewPost.Type

/** Where a page of `threads.inConversation` stops: the last thread shown. */
export const ThreadCursor = Schema.Struct({ lastReplyAt: Millis, id: MessageId })
export type ThreadCursor = typeof ThreadCursor.Type

/**
 * A Group notice (kind "system", ref GROUP_EVENT_REF): `body` is this as JSON, and the app writes the sentence.
 * Never unread, never in the Inbox, no replies or reactions. Apps skip a `type` they don't know.
 */
export const GROUP_EVENT_REF = "group-event"
export const GroupEvent = Schema.Union([
  /** By an invite link. */
  Schema.Struct({ type: Schema.Literal("joined"), member: MemberId }),
  /** A Bot added by its owner, or a person added by a member (`groups.addPeople`). */
  Schema.Struct({ type: Schema.Literal("added"), actor: MemberId, member: MemberId }),
  Schema.Struct({ type: Schema.Literal("left"), member: MemberId }),
  /** `actor` is left out for whoever the Group's "Show who removed someone" hides it from. */
  Schema.Struct({
    type: Schema.Literal("removed"),
    member: MemberId,
    banned: Schema.Boolean,
    actor: Schema.optionalKey(MemberId),
  }),
  /** A role given (`on`) or taken; `role` is its name then. */
  Schema.Struct({
    type: Schema.Literal("role"),
    actor: MemberId,
    member: MemberId,
    role: Schema.String,
    on: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("renamed"), actor: MemberId, name: Schema.String }),
  Schema.Struct({ type: Schema.Literal("photo"), actor: MemberId, removed: Schema.Boolean }),
  /**
   * A message pinned for everyone, posted in the pinned message's own flow (main flow or thread) in any
   * conversation kind (1:1 Chats and Bot chats too). `excerpt` is its text then (REPLY_EXCERPT at most).
   */
  Schema.Struct({ type: Schema.Literal("pinned"), actor: MemberId, message: MessageId, excerpt: Schema.String }),
])
export type GroupEvent = typeof GroupEvent.Type

/**
 * What a chat holds, by kind (`messages.shared`): "photos" are images and videos, "files" files and audio, "links" the
 * https links people and Bots wrote (`findLinks` of the body), "voice" voice messages.
 */
export const SharedKind = Schema.Literals(["photos", "files", "links", "voice"])
export type SharedKind = typeof SharedKind.Type

/** Pins per flow (a conversation's main flow, or one thread): shared ones, and separately my own "for me only" ones. */
export const MAX_PINS = 100

/**
 * A pinned message as `messages.pinned` lists it. Pins belong to a flow: a thread has its own, apart from the
 * main flow. Who may pin for everyone: either person in a 1:1 Chat; the person and the Bot in a Bot chat (and the
 * Bot's owner); `PinMessages` in a room. Approvals, steps, HTML pages, notices, requests and replies still being
 * written can't be pinned. Deleting a message unpins it.
 */
export const PinnedMessage = Schema.Struct({
  message: Message,
  pinnedAt: Millis,
  pinnedBy: MemberId,
  /** Pinned only for me ("Pin for me only", 1:1 Chats): nobody else sees it, and it posted no notice. */
  onlyForMe: Schema.Boolean,
})
export type PinnedMessage = typeof PinnedMessage.Type
