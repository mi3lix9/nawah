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
  /** When the photo last changed, null without one. Also the cache key for `groups.photo`. */
  photoUpdatedAt: Schema.NullOr(Millis),
  createdAt: Millis,
})
export type Group = typeof Group.Type

/** A Group photo: a square image the client has already cropped and resized (512 px). */
export const PhotoContentType = Schema.Literals(["image/jpeg", "image/png", "image/webp"])
export type PhotoContentType = typeof PhotoContentType.Type
export const MAX_PHOTO_BYTES = 512 * 1024
/** Base64 of at most MAX_PHOTO_BYTES bytes. */
export const PhotoData = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(Math.ceil(MAX_PHOTO_BYTES / 3) * 4),
)
export const GroupPhoto = Schema.Struct({ contentType: PhotoContentType, data: PhotoData })
export type GroupPhoto = typeof GroupPhoto.Type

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
