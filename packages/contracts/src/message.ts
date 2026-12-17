import { Schema } from "effect"
import { ConversationId, MemberId, MessageId, Millis, TurnId } from "./ids.ts"

export const MAX_BODY = 8000

export const MessageBody = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_BODY))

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
})
export type Reaction = typeof Reaction.Type

export const MessageKind = Schema.Literals(["text", "bot-reply", "bot-step", "approval", "system"])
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
  mentions: Schema.Array(Mention),
  reactions: Schema.Array(Reaction),
  /** For a thread root: replies and the last reply time. */
  replyCount: Schema.Number,
  lastReplyAt: Schema.NullOr(Millis),
  /** For a thread root: the thread's name; null shows the root's first line. */
  threadTitle: Schema.NullOr(ThreadTitle),
  /** Set on kind "bot-reply" and "bot-step"; "approval" messages carry an ApprovalId in `ref`. */
  botTurnId: Schema.NullOr(TurnId),
  ref: Schema.NullOr(Schema.String),
  streaming: Schema.Boolean,
  editedAt: Schema.NullOr(Millis),
  deletedAt: Schema.NullOr(Millis),
  createdAt: Millis,
})
export type Message = typeof Message.Type
