import { Effect, Schema } from "effect"
import { BotWithStatus } from "./bot.ts"
import { MutedUntil, NotifyLevelField, RoomLevelField } from "./folders.ts"
import { Group } from "./group.ts"
import { BotId, ChannelId, ConversationId, GroupId, MemberId, Millis, PersonId, RoomId } from "./ids.ts"
import { Message } from "./message.ts"
import { PersonWithStatus } from "./person.ts"

/** Group chats are gone: a Group with one room covers that case (migration 0007). */
/** `channel`: a Channel's posts and their comment threads (see channel.ts). */
export const ConversationKind = Schema.Literals(["chat", "room", "bot-chat", "channel"])
export type ConversationKind = typeof ConversationKind.Type

/**
 * A Chat that `to` hasn't accepted yet: `from` isn't in their Contacts, and they share no Group
 * that `to` made or joined themselves (one that somebody added them to doesn't count). Until then `from`
 * can send one message, and sees no read receipts and no presence of `to`. `to` reads it, then accepts
 * (`chats.acceptRequest`, or just by answering), deletes it (`chats.deleteRequest`) or blocks (`blocks.add`).
 */
export const ChatRequest = Schema.Struct({ from: PersonId, to: PersonId })
export type ChatRequest = typeof ChatRequest.Type

export const Conversation = Schema.Struct({
  id: ConversationId,
  kind: ConversationKind,
  roomId: Schema.NullOr(RoomId),
  groupId: Schema.NullOr(GroupId),
  botId: Schema.NullOr(BotId),
  /** Set on kind "channel"; older servers send no key. */
  channelId: Schema.NullOr(ChannelId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** Set on a Chat while it is a request; null once accepted, on every other kind, and from older servers. */
  request: Schema.NullOr(ChatRequest).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  createdAt: Millis,
})
export type Conversation = typeof Conversation.Type

/** Who is in a conversation, for headers and the mention picker. */
export const ConversationMembers = Schema.Struct({
  people: Schema.Array(PersonWithStatus),
  bots: Schema.Array(BotWithStatus),
  /** Bots that answered here as guests (not members), so their replies show a name and photo. */
  // A server from before guest mode sends no key: none, so its rows still decode.
  guests: Schema.Array(BotWithStatus).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  /** People who wrote here and have since left or been removed, so their messages keep their name and photo. */
  // A server from before this sends no key: none, so its rows still decode.
  former: Schema.Array(PersonWithStatus).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type ConversationMembers = typeof ConversationMembers.Type

/** My level and mute of one Room of a Group. `level` null: it follows the Group. */
export const RoomNotify = Schema.Struct({
  conversationId: ConversationId,
  level: RoomLevelField,
  mutedUntil: MutedUntil,
})
export type RoomNotify = typeof RoomNotify.Type

/** One row of the home list. A Group row stands for all its rooms. */
export const HomeRow = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("conversation"),
    conversation: Conversation,
    /** The other person (chat) or the Bot (bot-chat). */
    members: ConversationMembers,
    lastMessage: Schema.NullOr(Message),
    unread: Schema.Boolean,
    mentioned: Schema.Boolean,
    /** Muted for me until then (`MUTE_FOREVER` for Forever); null when not muted. */
    mutedUntil: MutedUntil,
    level: NotifyLevelField,
  }),
  Schema.Struct({
    type: Schema.Literal("group"),
    group: Group,
    /** Rooms with unread messages (prototype decision 5). */
    unreadRooms: Schema.Number,
    mentioned: Schema.Boolean,
    /** Set when the Group has one room: it opens straight into it. */
    singleRoomConversationId: Schema.NullOr(ConversationId),
    lastActivityAt: Millis,
    /** The whole Group muted for me until then; null when not muted. */
    mutedUntil: MutedUntil,
    level: NotifyLevelField,
    /**
     * Rooms that count in a badge by their level and their own mute (see NotifyLevel), when the row was made; the
     * Group's own mute isn't in it. Null from older servers: `unreadRooms`.
     */
    badgeRooms: Schema.NullOr(Schema.Number).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
    /** The Rooms with a level or a running mute of their own; the others follow the Group. */
    roomNotify: Schema.Array(RoomNotify).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  }),
])
export type HomeRow = typeof HomeRow.Type

export const ReadMarker = Schema.Struct({
  conversationId: ConversationId,
  memberId: MemberId,
  seq: Schema.Number,
})
export type ReadMarker = typeof ReadMarker.Type

/**
 * How far another member has got in a conversation's main flow: their app has the
 * messages up to `deliveredSeq` and they have read up to `readSeq` (≤ deliveredSeq).
 * A Bot's delivered mark moves while its computer is online; its read mark when it
 * starts a turn that includes the message.
 */
export const Receipt = Schema.Struct({
  memberId: MemberId,
  deliveredSeq: Schema.Number,
  readSeq: Schema.Number,
})
export type Receipt = typeof Receipt.Type

/**
 * Where one of my messages is for one member, for the context menu's "Read by" list.
 * `state` comes from the member's marks and is always known. The times are kept for
 * 48 hours only (RECEIPT_TIMES_MS), so they are null for older messages and for a
 * state not reached yet.
 */
export const MessageReceipt = Schema.Struct({
  memberId: MemberId,
  state: Schema.Literals(["sent", "delivered", "read"]),
  deliveredAt: Schema.NullOr(Millis),
  readAt: Schema.NullOr(Millis),
})
export type MessageReceipt = typeof MessageReceipt.Type

/** How long delivered and read times are kept (owner decision, 2026-12-17). */
export const RECEIPT_TIMES_MS = 48 * 60 * 60 * 1000
