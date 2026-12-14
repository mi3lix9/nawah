import { Schema } from "effect"
import { BotWithStatus } from "./bot.ts"
import { Group } from "./group.ts"
import { BotId, ConversationId, GroupId, MemberId, Millis, RoomId } from "./ids.ts"
import { Message } from "./message.ts"
import { PersonWithStatus } from "./person.ts"

export const ConversationKind = Schema.Literals(["chat", "group-chat", "room", "bot-chat"])
export type ConversationKind = typeof ConversationKind.Type

export const GroupChatTitle = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80))

export const Conversation = Schema.Struct({
  id: ConversationId,
  kind: ConversationKind,
  roomId: Schema.NullOr(RoomId),
  groupId: Schema.NullOr(GroupId),
  botId: Schema.NullOr(BotId),
  title: Schema.NullOr(GroupChatTitle),
  createdAt: Millis,
})
export type Conversation = typeof Conversation.Type

/** Who is in a conversation, for headers and the mention picker. */
export const ConversationMembers = Schema.Struct({
  people: Schema.Array(PersonWithStatus),
  bots: Schema.Array(BotWithStatus),
})
export type ConversationMembers = typeof ConversationMembers.Type

/** One row of the home list. A Group row stands for all its rooms. */
export const HomeRow = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("conversation"),
    conversation: Conversation,
    /** The other person (chat) or the Bot (bot-chat); empty for group chats. */
    members: ConversationMembers,
    lastMessage: Schema.NullOr(Message),
    unread: Schema.Boolean,
    mentioned: Schema.Boolean,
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
  }),
])
export type HomeRow = typeof HomeRow.Type

export const ReadMarker = Schema.Struct({
  conversationId: ConversationId,
  memberId: MemberId,
  seq: Schema.Number,
})
export type ReadMarker = typeof ReadMarker.Type
