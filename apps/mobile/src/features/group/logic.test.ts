import { EVERYONE_DEFAULT, PERMISSIONS } from "@nawah/contracts"
import { describe, expect, it } from "@effect/vitest"
import type { GroupView } from "@nawah/client"
import type { BotWithStatus, ConversationMembers, GroupMember, PersonWithStatus } from "@nawah/contracts"
import {
  canEditGroup,
  canManageRooms,
  endOf,
  groupMenu,
  groupTitles,
  matches,
  memberSections,
  roomBuckets,
  settingsMembers,
  stepPosition,
} from "./logic.ts"

const group = (photoUpdatedAt: number | null) =>
  ({ id: "g_1", name: "Design", ownerId: "p_owner", photoUpdatedAt, createdAt: 0 }) as GroupView["group"]

const room = (id: string, name: string) =>
  ({
    room: {
      id,
      groupId: "g_1",
      sectionId: null,
      conversationId: `c_${id}`,
      name,
      topic: null,
      position: 0,
      kind: "chat",
    },
    unread: false,
    mentioned: false,
  }) as GroupView["rooms"][number]

const view = (rooms: GroupView["rooms"]) =>
  ({
    group: group(null),
    sections: [],
    rooms,
    members: [
      { groupId: "g_1", memberId: "p_owner", role: "owner", joinedAt: 0 },
      { groupId: "g_1", memberId: "p_sara", role: "member", joinedAt: 0 },
      { groupId: "g_1", memberId: "b_atlas", role: "member", joinedAt: 0 },
    ],
    me: { groupId: "g_1", memberId: "p_owner", role: "owner", joinedAt: 0 },
  }) as unknown as GroupView

const as = (role: "owner" | "admin" | "member") =>
  ({
    me: { groupId: "g_1", memberId: "p_me", role, joinedAt: 0, roleIds: [] },
    myPermissions: role === "member" ? [...EVERYONE_DEFAULT] : [...PERMISSIONS],
  }) as never

describe("who edits a Group", () => {
  it("ManageGroup edits the name and photo; ManageRooms the rooms", () => {
    expect(canEditGroup(as("owner"))).toBe(true)
    expect(canManageRooms(as("admin"))).toBe(true)
  })
  it("a member with @everyone's defaults does not", () => {
    expect(canEditGroup(as("member"))).toBe(false)
    expect(canManageRooms(as("member"))).toBe(false)
  })
})

describe("the Group menu", () => {
  it("owner: Settings, Add room, Invite, Add Bot; no Leave (an owner can't leave)", () => {
    expect(groupMenu(as("owner"))).toEqual(["settings", "add-room", "invite", "add-bot"])
  })
  it("admin: everything, Leave last", () => {
    expect(groupMenu(as("admin"))).toEqual(["settings", "add-room", "invite", "add-bot", "leave"])
  })
  it("member: no Add room, still Settings (read-only) and Leave", () => {
    expect(groupMenu(as("member"))).toEqual(["settings", "invite", "add-bot", "leave"])
  })
  it("without CreateInvites or AddBots, those items go", () => {
    expect(groupMenu({ ...(as("member") as object), myPermissions: ["ViewRoom"] } as never)).toEqual([
      "settings",
      "leave",
    ])
  })
})

describe("the Group header", () => {
  it("a one-room Group is the Group: its name, then members", () => {
    const v = view([room("r1", "general")])
    expect(groupTitles(v, v.rooms[0]!.room)).toEqual({ title: "Design", sub: "2 members · 1 Bot" })
  })
  it("a room of a bigger Group: the room, then the Group", () => {
    const v = view([room("r1", "general"), room("r2", "design-review")])
    expect(groupTitles(v, v.rooms[1]!.room)).toEqual({ title: "#design-review", sub: "Design" })
  })
  it("the rooms list: the Group, then members", () => {
    const v = view([room("r1", "general"), room("r2", "design-review")])
    expect(groupTitles(v, null)).toEqual({ title: "Design", sub: "2 members · 1 Bot" })
  })
})

const person = (id: string, displayName: string) =>
  ({
    person: { id, handle: id.slice(2), displayName, avatarColor: "#000" },
    presence: "online",
  }) as unknown as PersonWithStatus
const bot = (id: string, displayName: string) => ({ bot: { id, displayName } }) as unknown as BotWithStatus

describe("Group settings members", () => {
  const members: ConversationMembers = {
    people: [person("p_sara", "Sara"), person("p_admin", "Ali"), person("p_owner", "Noor")],
    bots: [bot("b_atlas", "Atlas")],
    guests: [],
    former: [],
  }
  const roles = [
    { memberId: "p_sara", role: "member" },
    { memberId: "p_admin", role: "admin" },
    { memberId: "p_owner", role: "owner" },
    { memberId: "b_atlas", role: "member" },
  ] as unknown as ReadonlyArray<GroupMember>
  it("people by role (owner, admins, members), then Bots, each with its role", () => {
    expect(settingsMembers(members, roles).map((m) => [m.id, m.role])).toEqual([
      ["p_owner", "owner"],
      ["p_admin", "admin"],
      ["p_sara", "member"],
      ["b_atlas", "member"],
    ])
  })
  it("the members panel: admins who are here, then Online (Do not disturb too), Away, Offline, Bots; empty ones left out", () => {
    const more: ConversationMembers = {
      people: [...members.people, person("p_zed", "Zed"), person("p_away", "Bo")],
      bots: [bot("b_z", "Zeta"), bot("b_atlas", "Atlas")],
      guests: [],
      former: [],
    }
    const presence = { p_owner: "offline", p_admin: "dnd", p_sara: "dnd", p_zed: "online", p_away: "away" } as const
    const sections = memberSections(more, roles, (p) => presence[p.person.id as keyof typeof presence])
    expect(sections.map((s) => [s.key, s.rows.map((r) => (r.kind === "person" ? r.p.person.id : r.b.bot.id))])).toEqual(
      [
        ["admins", ["p_admin"]],
        ["online", ["p_sara", "p_zed"]],
        ["away", ["p_away"]],
        ["offline", ["p_owner"]], // an owner who is away from Nawah is offline, not an admin here
        ["bots", ["b_atlas", "b_z"]],
      ],
    )
    expect(memberSections({ people: [], bots: [], guests: [], former: [] }, roles, () => "online")).toEqual([])
  })

  it("puts here members under their highest role shown separately, before Online", () => {
    const hoist = (id: string, position: number) =>
      ({
        id,
        groupId: "g_1",
        name: id,
        color: null,
        position,
        permissions: [],
        mentionable: false,
        hoist: true,
        everyone: false,
      }) as never
    const withRoles = roles.map((m) => (m.memberId === "p_sara" ? { ...m, roleIds: ["ro_mods"] } : m))
    const presence = { p_owner: "offline", p_admin: "dnd", p_sara: "dnd" } as const
    const sections = memberSections(
      members,
      withRoles as never,
      (p) => presence[p.person.id as keyof typeof presence],
      [hoist("ro_mods", 2)],
    )
    expect(sections[0]).toMatchObject({ key: "role:ro_mods", title: "ro_mods" })
    expect(sections[0]!.rows.map((r) => (r.kind === "person" ? r.p.person.id : ""))).toEqual(["p_sara"])
    // No Admins block once roles are shown separately; the admin who is here is Online.
    expect(sections.map((s) => s.key)).not.toContain("admins")
  })
})

describe("the Rooms tab", () => {
  const at = (id: string, sectionId: string | null, position: number) => {
    const r = room(id, id)
    return { ...r, room: { ...r.room, sectionId, position } } as GroupView["rooms"][number]
  }
  const withSections = (rooms: GroupView["rooms"]) =>
    ({
      ...view(rooms),
      sections: [
        { id: "s_b", groupId: "g_1", name: "Later", position: 1 },
        { id: "s_a", groupId: "g_1", name: "First", position: 0 },
      ],
    }) as unknown as GroupView

  it("puts rooms with no Section first, then Sections in order, rooms by position", () => {
    const v = withSections([at("x", "s_b", 0), at("y", null, 1), at("z", "s_a", 2), at("w", "s_a", 1)])
    expect(roomBuckets(v, false).map((g) => [g.section.name, g.rooms.map((r) => r.room.id)])).toEqual([
      [null, ["y"]],
      ["First", ["w", "z"]],
      ["Later", ["x"]],
    ])
  })

  it("shows an empty Section only to editors, and never an empty no-Section bucket", () => {
    const v = withSections([at("x", "s_b", 0)])
    expect(roomBuckets(v, false).map((g) => g.section.name)).toEqual(["Later"])
    expect(roomBuckets(v, true).map((g) => g.section.name)).toEqual(["First", "Later"])
  })

  it("moves a room between its neighbours, or one past the end, and not past the edge", () => {
    const rooms = [at("a", null, 0), at("b", null, 1), at("c", null, 2)]
    expect(stepPosition(rooms, 0, 1)).toBe(1.5)
    expect(stepPosition(rooms, 1, 1)).toBe(3)
    expect(stepPosition(rooms, 2, -1)).toBe(0.5)
    expect(stepPosition(rooms, 0, -1)).toBeNull()
    expect(stepPosition(rooms, 2, 1)).toBeNull()
  })

  it("puts a moved room after the last one of its new Section", () => {
    const v = withSections([at("x", "s_b", 4), at("y", null, 1)])
    expect(endOf(v, "s_b")).toBe(5)
    expect(endOf(v, "s_a")).toBe(0)
  })
})

describe("the member search", () => {
  it("matches any word, any case; empty or spaces match all", () => {
    expect(matches("SAR", "Sara Ali", "sara")).toBe(true)
    expect(matches("  ", "anyone")).toBe(true)
    expect(matches("zed", "Sara", "sara")).toBe(false)
  })
})
