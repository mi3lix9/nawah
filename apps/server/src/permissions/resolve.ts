import { ALL_PERMISSION_BITS, bitOf, ROOM_PERMISSION_BITS, type GroupRole } from "@nawah/contracts"

// The pure half of the permission engine: bits in, bits out, no database. `GroupPermissions` loads the data
// and calls these. The rules are SPEC permissions §A "Room overwrites" (the same as Discord's).

/** A role as the resolver needs it: the bits it grants and where it sits. */
export interface RoleGrant {
  readonly id: string
  readonly position: number
  readonly permissions: bigint
  readonly everyone: boolean
}

/** One overwrite on a Section or room. Only room flags count: the resolver masks the rest out. */
export interface Overwrite {
  readonly targetKind: "role" | "member"
  readonly targetId: string
  readonly allow: bigint
  readonly deny: bigint
}

/** The overwrites that apply to a room: its Section's first, then its own. */
export interface Overwrites {
  readonly section: ReadonlyArray<Overwrite>
  readonly room: ReadonlyArray<Overwrite>
}

export const NO_OVERWRITES: Overwrites = { section: [], room: [] }

const ADMINISTRATOR = bitOf("Administrator")
const VIEW_ROOM = bitOf("ViewRoom")
const MANAGE_ROLES = bitOf("ManageRoles")
const MANAGE_ROOMS = bitOf("ManageRooms")

/**
 * What a member holds in the Group: the union of the bits of `@everyone` and every role they hold. The owner and
 * `Administrator` get everything. `roles` are the member's roles with `@everyone` among them.
 */
export const groupBits = (input: { readonly isOwner: boolean; readonly roles: ReadonlyArray<RoleGrant> }): bigint => {
  if (input.isOwner) return ALL_PERMISSION_BITS
  let bits = 0n
  for (const role of input.roles) bits |= role.permissions
  bits &= ALL_PERMISSION_BITS
  return bits & ADMINISTRATOR ? ALL_PERMISSION_BITS : bits
}

/** One layer of overwrites, in Discord's order: `@everyone`, then the member's roles together (denies, then allows), then the member. */
const applyLayer = (
  bits: bigint,
  overwrites: ReadonlyArray<Overwrite>,
  who: { readonly memberId: string; readonly everyoneId: string; readonly roleIds: ReadonlySet<string> },
): bigint => {
  const set = (b: bigint, o: { allow: bigint; deny: bigint }) =>
    (b & ~(o.deny & ROOM_PERMISSION_BITS)) | (o.allow & ROOM_PERMISSION_BITS)

  let out = bits
  const everyone = overwrites.find((o) => o.targetKind === "role" && o.targetId === who.everyoneId)
  if (everyone) out = set(out, everyone)

  let allow = 0n
  let deny = 0n
  for (const o of overwrites)
    if (o.targetKind === "role" && o.targetId !== who.everyoneId && who.roleIds.has(o.targetId)) {
      allow |= o.allow
      deny |= o.deny
    }
  out = set(out, { allow, deny })

  const mine = overwrites.find((o) => o.targetKind === "member" && o.targetId === who.memberId)
  return mine ? set(out, mine) : out
}

/**
 * What a member holds in a room, starting from their Group bits (`groupBits`):
 * 1. the owner and `Administrator` get everything, overwrites or not;
 * 2. the Section's overwrites apply, then the room's;
 * 3. without `ViewRoom`, every room bit is denied (the Group-level bits stay).
 */
export const roomBits = (input: {
  readonly isOwner: boolean
  /** The result of `groupBits` for this member. */
  readonly base: bigint
  readonly memberId: string
  /** The Group's `@everyone` role id. */
  readonly everyoneId: string
  /** The member's roles, `@everyone` included or not. */
  readonly roleIds: ReadonlySet<string>
  readonly overwrites: Overwrites
}): bigint => {
  if (input.isOwner || input.base & ADMINISTRATOR) return ALL_PERMISSION_BITS
  const who = { memberId: input.memberId, everyoneId: input.everyoneId, roleIds: input.roleIds }
  let bits = applyLayer(input.base, input.overwrites.section, who)
  bits = applyLayer(bits, input.overwrites.room, who)
  return bits & VIEW_ROOM ? bits : bits & ~ROOM_PERMISSION_BITS
}

/** The label stored in `group_members.role`: `admin` holds Administrator, or both ManageRoles and ManageRooms. */
export const roleLabel = (isOwner: boolean, bits: bigint): GroupRole => {
  if (isOwner) return "owner"
  const has = (flag: bigint) => (bits & flag) !== 0n
  return has(ADMINISTRATOR) || (has(MANAGE_ROLES) && has(MANAGE_ROOMS)) ? "admin" : "member"
}

/** A member's top position: the highest among their roles (0 for `@everyone` only), infinite for the owner. */
export const topOf = (isOwner: boolean, roles: ReadonlyArray<RoleGrant>): number =>
  isOwner ? Number.POSITIVE_INFINITY : roles.reduce((top, r) => Math.max(top, r.position), 0)
