import { describe, expect, it } from "@effect/vitest"
import {
  ALL_PERMISSION_BITS,
  EVERYONE_DEFAULT,
  fromBits,
  ROOM_PERMISSION_BITS,
  toBits,
  type Permission,
} from "@nawah/contracts"
import {
  groupBits,
  NO_OVERWRITES,
  roleLabel,
  roomBits,
  topOf,
  type Overwrite,
  type Overwrites,
  type RoleGrant,
} from "./resolve.ts"

const role = (id: string, position: number, flags: ReadonlyArray<Permission>, everyone = false): RoleGrant => ({
  id,
  position,
  permissions: toBits(flags),
  everyone,
})
const EVERYONE = role("everyone", 0, EVERYONE_DEFAULT, true)
const mods = role("mods", 2, ["ManageThreads", "ManageMessages"])
const muted = role("muted", 3, [])
const admin = role("admin", 1, ["Administrator"])

const allow = (targetKind: "role" | "member", targetId: string, ...flags: Array<Permission>): Overwrite => ({
  targetKind,
  targetId,
  allow: toBits(flags),
  deny: 0n,
})
const deny = (targetKind: "role" | "member", targetId: string, ...flags: Array<Permission>): Overwrite => ({
  targetKind,
  targetId,
  allow: 0n,
  deny: toBits(flags),
})

const inRoom = (
  roles: ReadonlyArray<RoleGrant>,
  overwrites: Overwrites = NO_OVERWRITES,
  options: { isOwner?: boolean; memberId?: string } = {},
) => {
  const isOwner = options.isOwner ?? false
  return fromBits(
    roomBits({
      isOwner,
      base: groupBits({ isOwner, roles }),
      memberId: options.memberId ?? "p_me",
      everyoneId: EVERYONE.id,
      roleIds: new Set(roles.map((r) => r.id)),
      overwrites,
    }),
  )
}

describe("groupBits", () => {
  it("is @everyone for a member with no role", () => {
    expect(fromBits(groupBits({ isOwner: false, roles: [EVERYONE] }))).toEqual(fromBits(toBits(EVERYONE_DEFAULT)))
  })

  it("is the union of @everyone and every role held", () => {
    const set = fromBits(groupBits({ isOwner: false, roles: [EVERYONE, mods, role("r", 4, ["BanMembers"])] }))
    expect(set).toEqual(expect.arrayContaining([...EVERYONE_DEFAULT, "ManageThreads", "ManageMessages", "BanMembers"]))
    expect(set).not.toContain("Administrator")
    expect(set).not.toContain("ManageRoles")
  })

  it("gives the owner everything, even with no roles at all", () => {
    expect(groupBits({ isOwner: true, roles: [] })).toBe(ALL_PERMISSION_BITS)
  })

  it("gives Administrator everything", () => {
    expect(groupBits({ isOwner: false, roles: [EVERYONE, admin] })).toBe(ALL_PERMISSION_BITS)
  })

  it("ignores bits no flag has", () => {
    const odd: RoleGrant = { id: "odd", position: 1, permissions: 1n << 50n, everyone: false }
    expect(groupBits({ isOwner: false, roles: [odd] })).toBe(0n)
  })
})

describe("roomBits", () => {
  it("without overwrites a room is the Group's bits", () => {
    expect(inRoom([EVERYONE])).toEqual(fromBits(toBits(EVERYONE_DEFAULT)))
  })

  it("the owner and Administrator get everything, whatever an overwrite says", () => {
    const wipe: Overwrites = { section: [], room: [deny("role", "everyone", "ViewRoom", "SendMessages")] }
    expect(inRoom([EVERYONE], wipe, { isOwner: true })).toHaveLength(20)
    expect(inRoom([EVERYONE, admin], wipe)).toHaveLength(20)
  })

  it("an @everyone deny takes a flag away", () => {
    const set = inRoom([EVERYONE], { section: [], room: [deny("role", "everyone", "SendMessages")] })
    expect(set).not.toContain("SendMessages")
    expect(set).toContain("ViewRoom")
  })

  it("a role's allow gives back what @everyone's deny took, and roles apply after @everyone", () => {
    const ow: Overwrites = {
      section: [],
      room: [deny("role", "everyone", "SendMessages"), allow("role", "mods", "SendMessages")],
    }
    expect(inRoom([EVERYONE, mods], ow)).toContain("SendMessages")
    expect(inRoom([EVERYONE], ow)).not.toContain("SendMessages")
  })

  it("the roles together deny first, then allow: one role's allow wins over another's deny", () => {
    const ow: Overwrites = {
      section: [],
      room: [deny("role", "muted", "SendMessages", "React"), allow("role", "mods", "SendMessages")],
    }
    const set = inRoom([EVERYONE, mods, muted], ow)
    expect(set).toContain("SendMessages")
    expect(set).not.toContain("React")
  })

  it("a member's overwrite comes last, over their roles", () => {
    const ow: Overwrites = {
      section: [],
      room: [deny("role", "everyone", "SendMessages"), allow("member", "p_me", "SendMessages")],
    }
    expect(inRoom([EVERYONE], ow)).toContain("SendMessages")
    expect(inRoom([EVERYONE], ow, { memberId: "p_other" })).not.toContain("SendMessages")
    const denied: Overwrites = {
      section: [],
      room: [allow("role", "mods", "UseBots"), deny("member", "p_me", "UseBots")],
    }
    expect(inRoom([EVERYONE, mods], denied)).not.toContain("UseBots")
  })

  it("a Section's overwrites apply first, then the room's: the room can undo the Section", () => {
    const section = [deny("role", "everyone", "AttachMedia", "CreatePolls")]
    const room = [allow("role", "everyone", "AttachMedia")]
    const set = inRoom([EVERYONE], { section, room })
    expect(set).toContain("AttachMedia")
    expect(set).not.toContain("CreatePolls")
    // And the Section alone.
    expect(inRoom([EVERYONE], { section, room: [] })).not.toContain("AttachMedia")
  })

  it("denies then allows inside one layer: an allow and a deny of one flag in one role set leave it allowed", () => {
    const both: Overwrite = {
      targetKind: "role",
      targetId: "everyone",
      allow: toBits(["React"]),
      deny: toBits(["React"]),
    }
    expect(inRoom([EVERYONE], { section: [], room: [both] })).toContain("React")
  })

  it("without ViewRoom every room bit is denied, and the Group-level bits stay", () => {
    const mod = role("manage", 5, ["ManageRooms", "ManageThreads", "MentionEveryone"])
    const set = inRoom([EVERYONE, mod], { section: [], room: [deny("role", "everyone", "ViewRoom")] })
    expect(set).not.toContain("ViewRoom")
    for (const flag of ["SendMessages", "ManageThreads", "MentionEveryone", "UseBots", "React"])
      expect(set).not.toContain(flag)
    expect(set).toEqual(expect.arrayContaining(["ManageRooms", "CreateInvites", "AddBots"]))
  })

  it("a role's ViewRoom allow lets one role into a private room", () => {
    const ow: Overwrites = {
      section: [],
      room: [deny("role", "everyone", "ViewRoom"), allow("role", "mods", "ViewRoom")],
    }
    expect(inRoom([EVERYONE, mods], ow)).toContain("ViewRoom")
    expect(inRoom([EVERYONE], ow)).not.toContain("ViewRoom")
  })

  it("an overwrite can't touch a Group-level flag", () => {
    const sneaky: Overwrite = {
      targetKind: "role",
      targetId: "everyone",
      allow: toBits(["ManageRoles"]),
      deny: toBits(["CreateInvites"]),
    }
    const set = inRoom([EVERYONE], { section: [], room: [sneaky] })
    expect(set).not.toContain("ManageRoles")
    expect(set).toContain("CreateInvites")
  })

  it("keeps the room mask to the room flags", () => {
    expect(fromBits(ROOM_PERMISSION_BITS)).toHaveLength(11)
  })
})

describe("roleLabel and topOf", () => {
  it("labels the owner, Administrator, and ManageRoles with ManageRooms as admin, others as member", () => {
    expect(roleLabel(true, 0n)).toBe("owner")
    expect(roleLabel(false, toBits(["Administrator"]))).toBe("admin")
    expect(roleLabel(false, toBits(["ManageRoles", "ManageRooms"]))).toBe("admin")
    expect(roleLabel(false, toBits(["ManageRoles"]))).toBe("member")
    expect(roleLabel(false, toBits(EVERYONE_DEFAULT))).toBe("member")
  })

  it("takes the highest position among the roles, 0 for @everyone only, infinity for the owner", () => {
    expect(topOf(false, [EVERYONE])).toBe(0)
    expect(topOf(false, [EVERYONE, mods, admin])).toBe(2)
    expect(topOf(true, [])).toBe(Number.POSITIVE_INFINITY)
  })
})
