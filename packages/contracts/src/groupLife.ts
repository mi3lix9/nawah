import { Effect, Schema } from "effect"
import { ConversationMembers } from "./conversation.ts"
import { Group, GroupMember, GroupName, Invite } from "./group.ts"
import { MemberId, Millis, PersonId } from "./ids.ts"
import { DisplayName, PersonWithStatus } from "./person.ts"

/**
 * Getting people into a Group and taking a Group away: adding people, its invite links, the invite page before
 * sign-in, deleting and bringing back, and the members of a big Group page by page.
 */

const orNull = <S extends Schema.Top>(schema: S) =>
  Schema.NullOr(schema).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null)))

// ---- adding people -------------------------------------------------------------------------------------------

/** People added to a Group in one go. */
export const MAX_ADD_PEOPLE = 50

export const AddedPeople = Schema.Struct({
  added: Schema.Array(GroupMember),
  /**
   * People who couldn't be added, never why (their "Who can add me to Groups", a block, a ban, that they left the Group by themselves, or no such person):
   * "Couldn't add N people. Send them an invite link." Whoever was in the Group already is in neither list.
   */
  skipped: Schema.Array(PersonId).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type AddedPeople = typeof AddedPeople.Type

// ---- invite links --------------------------------------------------------------------------------------------

/** Where the next page of `groups.invites` starts: the last invite of this one. */
export const InviteCursor = Schema.Struct({ expiresAt: Millis, code: Schema.String })
export type InviteCursor = typeof InviteCursor.Type

export const InviteList = Schema.Struct({
  /** Links that still work, the one that ends last first. `uses` is how many people joined with it. */
  invites: Schema.Array(Invite),
  /** Who made them, as I see them. */
  people: Schema.Array(PersonWithStatus).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  /** null: that was the last page. */
  next: orNull(InviteCursor),
})
export type InviteList = typeof InviteList.Type

/** Why an invite is dead. `unknown`: no such link (or one of a Group that is gone). */
export const InviteEnd = Schema.Literals(["ended", "used-up", "stopped", "unknown"])
export type InviteEnd = typeof InviteEnd.Type

/**
 * `GET /api/invite?code=`: an invite link, for someone who isn't signed in. A dead one says why and nothing about its
 * Group. The photos are absolute URLs that work while the invite does.
 */
export const InviteCard = Schema.Union([
  Schema.TaggedStruct("Works", {
    group: Schema.Struct({ name: GroupName, photo: orNull(Schema.String), memberCount: Schema.Number }),
    /** Who made the link; null once they left the Group. The photo only when they show it to everybody. */
    invitedBy: orNull(Schema.Struct({ name: DisplayName, avatarColor: Schema.String, photo: orNull(Schema.String) })),
    expiresAt: Millis,
  }),
  Schema.TaggedStruct("Dead", { why: InviteEnd }),
])
export type InviteCard = typeof InviteCard.Type

// ---- deleting a Group ---------------------------------------------------------------------------------------

/** How long its owner can bring a deleted Group back; then its data is removed for good. */
export const DELETED_GROUP_MS = 30 * 86_400_000

export const DeletedGroup = Schema.Struct({
  group: Group,
  deletedAt: Millis,
  /** From then on it can't be brought back. */
  goneAt: Millis,
})
export type DeletedGroup = typeof DeletedGroup.Type

// ---- members, page by page ----------------------------------------------------------------------------------

/** Where the next page of `groups.memberPage` starts: the last member of this one. */
export const MemberCursor = Schema.Struct({ joinedAt: Millis, memberId: MemberId })
export type MemberCursor = typeof MemberCursor.Type

export const MemberPage = Schema.Struct({
  /** Whoever joined first comes first. */
  members: Schema.Array(GroupMember),
  /** The same members as people and Bots, with their status as I may see it. */
  profiles: ConversationMembers,
  /** Members that match the search, on every page together. */
  total: Schema.Number.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  /** null: that was the last page. */
  next: orNull(MemberCursor),
})
export type MemberPage = typeof MemberPage.Type
