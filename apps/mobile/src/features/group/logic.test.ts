import { describe, expect, it } from "@effect/vitest"
import type { GroupView, Store } from "@nawah/client"
import type { BotWithStatus, ConversationMembers, GroupMember, Person, PersonWithStatus } from "@nawah/contracts"
import {
  canEditGroup,
  fitsPhoto,
  groupMenu,
  groupTitles,
  personOf,
  personPhotoKey,
  photoCache,
  photoKey,
  photoUri,
  settingsMembers,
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

describe("Group photos", () => {
  it("are cached per Group and photo version", () => {
    expect(photoKey(group(1700))).toBe("g_1:1700")
    expect(photoKey(group(1800))).not.toBe(photoKey(group(1700)))
  })
  it("no photo, nothing to fetch", () => {
    expect(photoKey(group(null))).toBeNull()
  })
  it("show as a data URI", () => {
    expect(photoUri({ contentType: "image/jpeg", data: "AAAA" })).toBe("data:image/jpeg;base64,AAAA")
  })
  it("fit when the decoded bytes are at most 512 KB", () => {
    // Base64 of n bytes: 4 chars per 3 bytes, "=" padding the last group.
    const b64 = (n: number) => {
      const pad = (3 - (n % 3)) % 3
      return "A".repeat(Math.ceil(n / 3) * 4 - pad) + "=".repeat(pad)
    }
    expect(fitsPhoto(b64(512 * 1024))).toBe(true)
    expect(fitsPhoto(b64(512 * 1024 + 1))).toBe(false)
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

describe("the photo cache", () => {
  it("keeps only the most recently used photos", () => {
    const c = photoCache(2)
    c.set("g_1:1", "a")
    c.set("g_2:1", "b")
    c.get("g_1:1")
    c.set("g_3:1", "c")
    expect([c.get("g_1:1"), c.get("g_2:1"), c.get("g_3:1")]).toEqual(["a", undefined, "c"])
  })
  it("peek reads without changing which entry is evicted next", () => {
    const c = photoCache(2)
    c.set("g_1:1", "a")
    c.set("g_2:1", "b")
    expect(c.peek("g_1:1")).toBe("a")
    c.set("g_3:1", "c")
    expect([c.peek("g_1:1"), c.peek("g_2:1")]).toEqual([undefined, "b"])
  })
  it("drops a Group's old photo when it changes", () => {
    const c = photoCache(20)
    c.set("g_1:1", "old")
    c.set("g_10:1", "other")
    c.set("g_1:2", "new")
    expect([c.get("g_1:1"), c.get("g_1:2"), c.get("g_10:1")]).toEqual([undefined, "new", "other"])
  })
  it("forgets everything on clear", () => {
    const c = photoCache(20)
    c.set("g_1:1", "a")
    c.clear()
    expect(c.get("g_1:1")).toBeUndefined()
  })
})

describe("person photos", () => {
  const person = (id: string, photoUpdatedAt: number | null) =>
    ({ id, handle: id, displayName: id, avatarColor: "#000000", photoUpdatedAt, createdAt: 0 }) as Person

  it("the cache key is p:<id>:<photoUpdatedAt>, none without a photo, and never a Group's key", () => {
    expect(personPhotoKey(person("p_1", 5))).toBe("p:p_1:5")
    expect(personPhotoKey(person("p_1", null))).toBeNull()
    expect(personPhotoKey(person("g_1", 5))).not.toBe(photoKey(group(5)))
  })

  it("a person's new photo replaces their old one in the cache, not someone else's", () => {
    const c = photoCache(20)
    c.set("p:p_1:1", "old")
    c.set("p:p_12:1", "other")
    c.set("p:p_1:2", "new")
    expect(c.peek("p:p_1:1")).toBeUndefined()
    expect(c.peek("p:p_12:1")).toBe("other")
    expect(c.peek("p:p_1:2")).toBe("new")
  })

  it("personOf finds me, a conversation member, or nobody", () => {
    const me = { person: person("p_me", null) } as PersonWithStatus
    const ana = { person: person("p_ana", 3) } as PersonWithStatus
    const store = {
      me,
      home: [],
      conversations: { c_1: { members: { people: [ana], bots: [] } } },
    } as unknown as Store
    expect(personOf(store, "p_me")).toBe(me.person)
    expect(personOf(store, "p_ana")).toBe(ana.person)
    expect(personOf(store, "p_nobody")).toBeNull()
  })
})
