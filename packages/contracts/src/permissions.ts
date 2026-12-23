import { Schema } from "effect"
import { GroupId, MemberId, Millis, PersonId, RoleId } from "./ids.ts"

// Permissions (specs/permissions/SPEC.md). Sections below belong to one part of that work each, so the parts
// append to their own section and never touch another's.

// ---- 0 · Engine: Group permission flags ---------------------------------------------------------------

/**
 * Every Group permission flag, in bit order: the position in this array IS the bit (`1n << index`) the server
 * stores as an `int8` bitfield. These positions are stored data. Never reorder or remove a flag; a new flag
 * is appended and takes the next free bit (63 at most).
 *
 * The room flags (`ViewRoom` through `MentionEveryone` and `UseBots`) are the only ones an overwrite may set.
 */
export const PERMISSIONS = [
  "Administrator", // 0
  "ManageGroup", // 1
  "ManageRoles", // 2
  "ManageRooms", // 3
  "CreateInvites", // 4
  "RemoveMembers", // 5
  "BanMembers", // 6
  "ViewRoom", // 7
  "SendMessages", // 8
  "SendInThreads", // 9
  "CreateThreads", // 10
  "ManageThreads", // 11
  "ManageMessages", // 12
  "AttachMedia", // 13
  "CreatePolls", // 14
  "React", // 15
  "MentionEveryone", // 16
  "UseBots", // 17
  "AddBots", // 18
  "ManageBots", // 19
  /** Pin and unpin messages for everyone in a room (Discord's Pin Messages). Not in `@everyone` by default. */
  "PinMessages", // 20
  /** Make and edit the Group's sticker packs. Not in `@everyone` by default. */
  "ManageStickers", // 21
] as const

export const Permission = Schema.Literals(PERMISSIONS)
export type Permission = typeof Permission.Type

/**
 * A set of permissions on the wire: flag names. A name this version doesn't know is kept as is and ignored
 * (`fromBits`, `can`), so a flag added later never fails an older client's decoding.
 */
export const PermissionSet = Schema.Array(Schema.String)
export type PermissionSet = typeof PermissionSet.Type

/** The flags that apply inside a room and may appear in an overwrite on a room or Section. */
export const ROOM_FLAGS = [
  "ViewRoom",
  "SendMessages",
  "SendInThreads",
  "CreateThreads",
  "ManageThreads",
  "ManageMessages",
  "AttachMedia",
  "CreatePolls",
  "React",
  "MentionEveryone",
  "UseBots",
  "PinMessages",
] as const satisfies ReadonlyArray<Permission>

/** What `@everyone` holds in a new Group: what a member could do before roles existed. */
export const EVERYONE_DEFAULT = [
  "CreateInvites",
  "ViewRoom",
  "SendMessages",
  "SendInThreads",
  "CreateThreads",
  "AttachMedia",
  "CreatePolls",
  "React",
  "UseBots",
  "AddBots",
] as const satisfies ReadonlyArray<Permission>

export const bitOf = (flag: Permission): bigint => 1n << BigInt(PERMISSIONS.indexOf(flag))

/** A set of flag names as the bitfield the server stores. Unknown names are ignored. */
export const toBits = (set: ReadonlyArray<string>): bigint => {
  let bits = 0n
  for (const name of set) {
    const i = (PERMISSIONS as ReadonlyArray<string>).indexOf(name)
    if (i >= 0) bits |= 1n << BigInt(i)
  }
  return bits
}

/** A bitfield as flag names, in bit order. Bits that no flag has are ignored. */
export const fromBits = (bits: bigint): Array<Permission> => PERMISSIONS.filter((_, i) => (bits >> BigInt(i)) & 1n)

export const ALL_PERMISSION_BITS: bigint = toBits(PERMISSIONS)
export const ROOM_PERMISSION_BITS: bigint = toBits(ROOM_FLAGS)
export const EVERYONE_DEFAULT_BITS: bigint = toBits(EVERYONE_DEFAULT)

// ---- 0 · Engine: Group roles ---------------------------------------------------------------------------

/** A Group role. Every Group has exactly one with `everyone: true`, at position 0, named `@everyone`. */
export const Role = Schema.Struct({
  id: RoleId,
  groupId: GroupId,
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  /** A theme accent key, or null for the default. */
  color: Schema.NullOr(Schema.String),
  /** Unique within a Group; higher is above. `@everyone` is 0. */
  position: Schema.Number,
  permissions: PermissionSet,
  mentionable: Schema.Boolean,
  /** Shown as its own block in the member list. */
  hoist: Schema.Boolean,
  everyone: Schema.Boolean,
})
export type Role = typeof Role.Type

// ---- A · Group roles, overwrites and bans ---------------------------------------------------------------

export const RoleName = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32))
/** A theme accent key. */
export const RoleColor = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32))

/** A Group has at most this many roles (`@everyone` included). */
export const MAX_ROLES = 100

/** What an overwrite sits on: a Section or a room (`id` is its `SectionId` or `RoomId`). */
export const OverwriteScope = Schema.Struct({ kind: Schema.Literals(["section", "room"]), id: Schema.String })
export type OverwriteScope = typeof OverwriteScope.Type

/** Who an overwrite is for: a role (its `RoleId`) or one member (their `MemberId`). */
export const OverwriteTarget = Schema.Struct({ kind: Schema.Literals(["role", "member"]), id: Schema.String })
export type OverwriteTarget = typeof OverwriteTarget.Type

/** One row of a Section's or room's Permissions tab. `allow` and `deny` hold room flags only; a flag in neither is inherited. */
export const Overwrite = Schema.Struct({
  scope: OverwriteScope,
  target: OverwriteTarget,
  allow: PermissionSet,
  deny: PermissionSet,
})
export type Overwrite = typeof Overwrite.Type

export const GroupBan = Schema.Struct({
  groupId: GroupId,
  memberId: MemberId,
  /** Who banned them. */
  by: MemberId,
  reason: Schema.NullOr(Schema.String),
  createdAt: Millis,
})
export type GroupBan = typeof GroupBan.Type

export const BanReason = Schema.String.check(Schema.isMaxLength(200))

/** A new room that only these see (besides people who hold `Administrator`, and the person making it). */
export const PrivateRoom = Schema.Struct({
  roleIds: Schema.Array(RoleId).check(Schema.isMaxLength(MAX_ROLES)),
  memberIds: Schema.Array(MemberId).check(Schema.isMaxLength(100)),
})
export type PrivateRoom = typeof PrivateRoom.Type

// ---- B · Privacy ---------------------------------------------------------------------------------------

export const PRIVACY_KEYS = ["lastSeen", "photo", "messages", "groupAdds", "search", "forwards"] as const
export const PrivacyKey = Schema.Literals(PRIVACY_KEYS)
export type PrivacyKey = typeof PrivacyKey.Type

export const PRIVACY_BASES = ["everybody", "contacts", "nobody"] as const
export const PrivacyBase = Schema.Literals(PRIVACY_BASES)
export type PrivacyBase = typeof PrivacyBase.Type

/** The most people one "Always allow" or "Never allow" list holds. */
export const MAX_PRIVACY_LIST = 200

/**
 * Who may see one thing of mine. Resolved in this order: `deny` wins, then `allow`, then `base` (`contacts` means the
 * viewer is in my Contacts). A person I blocked is always refused, whatever the rule says.
 */
export const PrivacyRule = Schema.Struct({
  base: PrivacyBase,
  allow: Schema.Array(PersonId).check(Schema.isMaxLength(MAX_PRIVACY_LIST)),
  deny: Schema.Array(PersonId).check(Schema.isMaxLength(MAX_PRIVACY_LIST)),
})
export type PrivacyRule = typeof PrivacyRule.Type

/** What a missing rule means: everybody, no exceptions. */
export const DEFAULT_PRIVACY_RULE: PrivacyRule = { base: "everybody", allow: [], deny: [] }

/** My privacy settings: one rule for each key, and whether read receipts are on (both ways). */
export const PrivacySettings = Schema.Struct({
  lastSeen: PrivacyRule,
  photo: PrivacyRule,
  messages: PrivacyRule,
  groupAdds: PrivacyRule,
  search: PrivacyRule,
  forwards: PrivacyRule,
  readReceipts: Schema.Boolean,
})
export type PrivacySettings = typeof PrivacySettings.Type

export const DEFAULT_PRIVACY: PrivacySettings = {
  lastSeen: DEFAULT_PRIVACY_RULE,
  photo: DEFAULT_PRIVACY_RULE,
  messages: DEFAULT_PRIVACY_RULE,
  groupAdds: DEFAULT_PRIVACY_RULE,
  search: DEFAULT_PRIVACY_RULE,
  forwards: DEFAULT_PRIVACY_RULE,
  readReceipts: true,
}

/** The most people one person has in their Contacts, and the most they block. */
export const MAX_CONTACTS = 2000
export const MAX_BLOCKS = 1000

/** `lastSeen` is rounded to these: within 3 days, 7, 30, or longer. */
export const LAST_SEEN_RECENTLY_MS = 3 * 86_400_000
export const LAST_SEEN_WEEK_MS = 7 * 86_400_000
export const LAST_SEEN_MONTH_MS = 30 * 86_400_000

/** A last-seen time as a viewer who may not see it gets it. */
export const roundLastSeen = (at: number, now: number): "recently" | "week" | "month" | "long-ago" => {
  const age = now - at
  return age <= LAST_SEEN_RECENTLY_MS
    ? "recently"
    : age <= LAST_SEEN_WEEK_MS
      ? "week"
      : age <= LAST_SEEN_MONTH_MS
        ? "month"
        : "long-ago"
}

/**
 * One rule applied to one viewer (SPEC permissions §B): `deny` wins, then `allow`, then `base`.
 * The server and the in-memory fake both use it, so they can't drift apart.
 */
export const ruleAllows = (rule: PrivacyRule, viewer: string, viewerIsContact: boolean): boolean =>
  (rule.deny as ReadonlyArray<string>).includes(viewer)
    ? false
    : (rule.allow as ReadonlyArray<string>).includes(viewer)
      ? true
      : rule.base === "everybody"
        ? true
        : rule.base === "contacts"
          ? viewerIsContact
          : false

// ---- C · Bot access ------------------------------------------------------------------------------------

/** What a person may do with a Bot, highest first. `blocked` is outside the order: it ends all use. */
export const BOT_LEVELS = ["owner", "trusted", "user", "none", "blocked"] as const
export const BotLevel = Schema.Literals(BOT_LEVELS)
export type BotLevel = typeof BotLevel.Type

/** Where someone reaches a Bot: in a conversation it is a member of, as a guest in one it isn't in, or by opening a Bot Chat. */
export const BOT_PLACES = ["member", "guest", "chat"] as const
export const BotPlace = Schema.Literals(BOT_PLACES)
export type BotPlace = typeof BotPlace.Type

/** `level` is at least `min` (`blocked` is never at least anything). */
export const levelAtLeast = (level: BotLevel, min: Exclude<BotLevel, "blocked">): boolean =>
  level !== "blocked" && BOT_LEVELS.indexOf(level) <= BOT_LEVELS.indexOf(min)
