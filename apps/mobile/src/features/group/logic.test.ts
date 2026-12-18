import { describe, expect, it } from "@effect/vitest"
import type { GroupView } from "@nawah/client"
import type { BotWithStatus, ConversationMembers, GroupMember, PersonWithStatus } from "@nawah/contracts"
import { canEditGroup, groupMenu, groupTitles, settingsMembers } from "./logic.ts"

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

describe("who edits a Group", () => {
  it("owner and admins edit", () => {
    expect(canEditGroup("owner")).toBe(true)
    expect(canEditGroup("admin")).toBe(true)
  })
  it("a member does not", () => {
    expect(canEditGroup("member")).toBe(false)
  })
})

describe("the Group menu", () => {
  it("owner: Settings, Add room, Invite, Add Bot; no Leave (an owner can't leave)", () => {
    expect(groupMenu("owner")).toEqual(["settings", "add-room", "invite", "add-bot"])
  })
  it("admin: everything, Leave last", () => {
    expect(groupMenu("admin")).toEqual(["settings", "add-room", "invite", "add-bot", "leave"])
  })
  it("member: no Add room, still Settings (read-only) and Leave", () => {
    expect(groupMenu("member")).toEqual(["settings", "invite", "add-bot", "leave"])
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
})
