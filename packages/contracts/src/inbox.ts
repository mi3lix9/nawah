import { Effect, Schema } from "effect"
import {
  ApprovalId,
  BotRequestId,
  ConversationId,
  GroupId,
  InboxItemId,
  MemberId,
  MessageId,
  Millis,
  PersonId,
} from "./ids.ts"

export const InboxKind = Schema.Literals(["mention", "reply", "approval", "invite", "bot-request"])
export type InboxKind = typeof InboxKind.Type

export const InboxItem = Schema.Struct({
  id: InboxItemId,
  personId: PersonId,
  kind: InboxKind,
  actorId: MemberId,
  conversationId: Schema.NullOr(ConversationId),
  messageId: Schema.NullOr(MessageId),
  approvalId: Schema.NullOr(ApprovalId),
  /** Set on kind "bot-request": answer it with `bots.answerRequest`. Missing from older servers. */
  requestId: Schema.NullOr(BotRequestId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  groupId: Schema.NullOr(GroupId),
  /**
   * True on a "Notify members" pin notification, written as kind "mention" so older clients still decode it:
   * `messageId` is the pinned message, `actorId` who pinned it, `preview` its excerpt. False elsewhere and from older servers.
   */
  pin: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  /** A short excerpt, so the Inbox renders without extra fetches. */
  preview: Schema.String,
  createdAt: Millis,
  readAt: Schema.NullOr(Millis),
})
export type InboxItem = typeof InboxItem.Type
