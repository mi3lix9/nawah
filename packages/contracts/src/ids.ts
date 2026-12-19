import { Schema } from "effect"

// Ids are UUID v7 strings with a kind prefix (p_, b_, g_ ...), so they sort by time
// and a MemberId tells a person from a Bot without a lookup.
export const PersonId = Schema.String.pipe(Schema.brand("PersonId"))
export type PersonId = typeof PersonId.Type
/** A sign-in session, safe to show to its owner (never the token or its hash). */
export const SessionId = Schema.String.pipe(Schema.brand("SessionId"))
export type SessionId = typeof SessionId.Type
export const BotId = Schema.String.pipe(Schema.brand("BotId"))
export type BotId = typeof BotId.Type
/** A PersonId or a BotId: `p_…` or `b_…`. */
export const MemberId = Schema.String.pipe(Schema.brand("MemberId"))
export type MemberId = typeof MemberId.Type
export const GroupId = Schema.String.pipe(Schema.brand("GroupId"))
export type GroupId = typeof GroupId.Type
/** A Group role (`ro_…`), including the Group's `@everyone`. */
export const RoleId = Schema.String.pipe(Schema.brand("RoleId"))
export type RoleId = typeof RoleId.Type
export const SectionId = Schema.String.pipe(Schema.brand("SectionId"))
export type SectionId = typeof SectionId.Type
export const RoomId = Schema.String.pipe(Schema.brand("RoomId"))
export type RoomId = typeof RoomId.Type
export const ConversationId = Schema.String.pipe(Schema.brand("ConversationId"))
export type ConversationId = typeof ConversationId.Type
export const MessageId = Schema.String.pipe(Schema.brand("MessageId"))
export type MessageId = typeof MessageId.Type
export const InboxItemId = Schema.String.pipe(Schema.brand("InboxItemId"))
export type InboxItemId = typeof InboxItemId.Type
export const ConnectorId = Schema.String.pipe(Schema.brand("ConnectorId"))
export type ConnectorId = typeof ConnectorId.Type
export const TurnId = Schema.String.pipe(Schema.brand("TurnId"))
export type TurnId = typeof TurnId.Type
export const ApprovalId = Schema.String.pipe(Schema.brand("ApprovalId"))
export type ApprovalId = typeof ApprovalId.Type
export const ApprovalRuleId = Schema.String.pipe(Schema.brand("ApprovalRuleId"))
export type ApprovalRuleId = typeof ApprovalRuleId.Type
/** A request to a Bot's owner to let someone use it (`br_…`). */
export const BotRequestId = Schema.String.pipe(Schema.brand("BotRequestId"))
export type BotRequestId = typeof BotRequestId.Type
export const CommandId = Schema.String.pipe(Schema.brand("CommandId"))
export type CommandId = typeof CommandId.Type

/** Ids that live in T3, opaque to Nawah. */
export const T3ProjectId = Schema.String.pipe(Schema.brand("T3ProjectId"))
export type T3ProjectId = typeof T3ProjectId.Type
export const T3ThreadId = Schema.String.pipe(Schema.brand("T3ThreadId"))
export type T3ThreadId = typeof T3ThreadId.Type
export const T3RequestId = Schema.String.pipe(Schema.brand("T3RequestId"))
export type T3RequestId = typeof T3RequestId.Type

/** Unix epoch milliseconds. */
export const Millis = Schema.Number
export type Millis = typeof Millis.Type

export const isBotMember = (id: MemberId): boolean => id.startsWith("b_")

/** A Channel (`ch_…`). */
export const ChannelId = Schema.String.pipe(Schema.brand("ChannelId"))
export type ChannelId = typeof ChannelId.Type
