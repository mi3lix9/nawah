import { Schema } from "effect"
import { ConversationId, GroupId, MemberId, Millis, PersonId, RoomId, SectionId } from "./ids.ts"

export const GroupName = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80))
export const RoomName = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,39}$/))
export const RoomTopic = Schema.String.check(Schema.isMaxLength(250))
export const SectionName = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40))

export const Group = Schema.Struct({
  id: GroupId,
  name: GroupName,
  ownerId: PersonId,
  createdAt: Millis,
})
export type Group = typeof Group.Type

export const Section = Schema.Struct({
  id: SectionId,
  groupId: GroupId,
  name: SectionName,
  position: Schema.Number,
})
export type Section = typeof Section.Type

export const Room = Schema.Struct({
  id: RoomId,
  groupId: GroupId,
  sectionId: Schema.NullOr(SectionId),
  /** The room's conversation; every room has exactly one. */
  conversationId: ConversationId,
  name: RoomName,
  topic: Schema.NullOr(RoomTopic),
  position: Schema.Number,
  kind: Schema.Literal("chat"),
})
export type Room = typeof Room.Type

export const GroupRole = Schema.Literals(["owner", "admin", "member"])
export type GroupRole = typeof GroupRole.Type

export const GroupMember = Schema.Struct({
  groupId: GroupId,
  memberId: MemberId,
  role: GroupRole,
  joinedAt: Millis,
})
export type GroupMember = typeof GroupMember.Type

export const Invite = Schema.Struct({
  code: Schema.String,
  groupId: GroupId,
  createdBy: PersonId,
  expiresAt: Millis,
  maxUses: Schema.NullOr(Schema.Number),
  uses: Schema.Number,
})
export type Invite = typeof Invite.Type

export const InvitePreview = Schema.Struct({
  group: Group,
  memberCount: Schema.Number,
  expiresAt: Millis,
})
export type InvitePreview = typeof InvitePreview.Type

export const RoomWithUnread = Schema.Struct({
  room: Room,
  unread: Schema.Boolean,
  mentioned: Schema.Boolean,
})
export type RoomWithUnread = typeof RoomWithUnread.Type
