import { Schema } from "effect"
import { ApprovalId, ConversationId, GroupId, InboxItemId, MemberId, MessageId, Millis, PersonId } from "./ids.ts"

export const InboxKind = Schema.Literals(["mention", "reply", "approval", "invite"])
export type InboxKind = typeof InboxKind.Type

export const InboxItem = Schema.Struct({
  id: InboxItemId,
  personId: PersonId,
  kind: InboxKind,
  actorId: MemberId,
  conversationId: Schema.NullOr(ConversationId),
  messageId: Schema.NullOr(MessageId),
  approvalId: Schema.NullOr(ApprovalId),
  groupId: Schema.NullOr(GroupId),
  /** A short excerpt, so the Inbox renders without extra fetches. */
  preview: Schema.String,
  createdAt: Millis,
  readAt: Schema.NullOr(Millis),
})
export type InboxItem = typeof InboxItem.Type
