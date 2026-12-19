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

/** "pin": a message pinned with "Notify members" (`messageId` is the pinned message, `actorId` who pinned it). */
export const InboxKind = Schema.Literals(["mention", "reply", "approval", "invite", "bot-request", "pin"])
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
  /** A short excerpt, so the Inbox renders without extra fetches. */
  preview: Schema.String,
  createdAt: Millis,
  readAt: Schema.NullOr(Millis),
})
export type InboxItem = typeof InboxItem.Type
