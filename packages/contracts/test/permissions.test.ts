import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  ALL_PERMISSION_BITS,
  BOT_LEVELS,
  EVERYONE_DEFAULT,
  EVERYONE_DEFAULT_BITS,
  fromBits,
  GroupMember,
  levelAtLeast,
  LiveEvent,
  Message,
  NawahRpcs,
  PERMISSIONS,
  Person,
  RoomWithUnread,
  ROOM_FLAGS,
  roundLastSeen,
  ruleAllows,
  Status,
  toBits,
} from "../src/index.ts"

describe("permissions", () => {
  it("has the 22 flags of the spec, with the bit positions stored data depends on", () => {
    expect(PERMISSIONS).toHaveLength(22)
    expect(new Set(PERMISSIONS).size).toBe(22)
    // Stored as int8: these never move.
    expect(PERMISSIONS.indexOf("Administrator")).toBe(0)
    expect(PERMISSIONS.indexOf("ViewRoom")).toBe(7)
    expect(PERMISSIONS.indexOf("UseBots")).toBe(17)
    expect(PERMISSIONS.indexOf("ManageBots")).toBe(19)
    expect(PERMISSIONS.indexOf("PinMessages")).toBe(20)
    expect(PERMISSIONS.indexOf("ManageStickers")).toBe(21)
  })

  it("round-trips a set through its bits, in bit order", () => {
    expect(fromBits(toBits(["React", "ViewRoom"]))).toEqual(["ViewRoom", "React"])
    expect(fromBits(ALL_PERMISSION_BITS)).toEqual([...PERMISSIONS])
    expect(fromBits(0n)).toEqual([])
  })

  it("ignores names and bits it doesn't know, so a newer server never breaks an older client", () => {
    expect(toBits(["ViewRoom", "FlyToTheMoon"])).toBe(toBits(["ViewRoom"]))
    expect(fromBits(toBits(["ViewRoom"]) | (1n << 40n))).toEqual(["ViewRoom"])
  })

  it("keeps the room flags together, from ViewRoom to UseBots, and gives @everyone today's member rights", () => {
    expect(ROOM_FLAGS.every((f) => PERMISSIONS.includes(f))).toBe(true)
    expect(ROOM_FLAGS).toHaveLength(12)
    // Pinning is an admin right by default, like Discord's Pin Messages.
    expect(ROOM_FLAGS).toContain("PinMessages")
    expect(EVERYONE_DEFAULT).not.toContain("PinMessages")
    expect(EVERYONE_DEFAULT).toHaveLength(10)
    // The value the 0024 migration writes for @everyone.
    expect(EVERYONE_DEFAULT_BITS).toBe(452496n)
  })

  it("orders Bot levels", () => {
    expect(BOT_LEVELS[0]).toBe("owner")
    expect(levelAtLeast("trusted", "user")).toBe(true)
    expect(levelAtLeast("none", "user")).toBe(false)
    expect(levelAtLeast("blocked", "user")).toBe(false)
  })

  it("decodes a Group member from a server older than permissions with no roleIds", () => {
    const member = Schema.decodeUnknownSync(GroupMember)({
      groupId: "g_1",
      memberId: "p_1",
      role: "member",
      joinedAt: 1,
    })
    expect(member.roleIds).toEqual([])
  })

  it("decodes a room from a server older than permissions with the member rights", () => {
    const room = {
      id: "r_1",
      groupId: "g_1",
      sectionId: null,
      conversationId: "c_1",
      name: "general",
      topic: null,
      icon: null,
      position: 1,
      kind: "chat",
    }
    const decoded = Schema.decodeUnknownSync(RoomWithUnread)({ room, unread: false, mentioned: false })
    expect(decoded.myPermissions).toEqual([...EVERYONE_DEFAULT])
  })
})

describe("Contacts and privacy (part B)", () => {
  const person = {
    id: "p_1",
    handle: "ann",
    displayName: "Ann",
    avatarColor: "#fff",
    photoUpdatedAt: null,
    createdAt: 1,
  }

  it("decodes a Person from a server older than Contacts with no contact", () => {
    expect(Schema.decodeUnknownSync(Person)(person).contact).toBeNull()
    expect(Schema.decodeUnknownSync(Person)({ ...person, contact: { name: "Mum" } }).contact).toEqual({ name: "Mum" })
  })

  it("decodes a Status and a PresenceChanged from a server older than last seen with lastSeen null", () => {
    const status = { personId: "p_1", presence: "offline", dnd: false, custom: null }
    expect(Schema.decodeUnknownSync(Status)(status).lastSeen).toBeNull()
    expect(Schema.decodeUnknownSync(Status)({ ...status, lastSeen: { approx: "week" } }).lastSeen).toEqual({
      approx: "week",
    })
    expect(Schema.decodeUnknownSync(Status)({ ...status, lastSeen: { at: 5 } }).lastSeen).toEqual({ at: 5 })
    const event = Schema.decodeUnknownSync(LiveEvent)({
      _tag: "PresenceChanged",
      memberId: "p_1",
      presence: "online",
      dnd: false,
      custom: null,
    })
    expect(event._tag === "PresenceChanged" && event.lastSeen).toBeNull()
  })

  it("decodes a Message from a server older than forward privacy with no forwardedFromName", () => {
    const encoded = Schema.encodeSync(Message)(
      Schema.decodeUnknownSync(Message)({
        id: "m_1",
        conversationId: "c_1",
        seq: 1,
        authorId: "p_1",
        kind: "text",
        body: "hi",
        threadRootId: null,
        alsoSentToRoom: false,
        replyTo: null,
        mentions: [],
        reactions: [],
        replyCount: 0,
        lastReplyAt: null,
        threadTitle: null,
        threadClosedAt: null,
        threadClosedBy: null,
        botTurnId: null,
        ref: null,
        streaming: false,
        editedAt: null,
        deletedAt: null,
        createdAt: 1,
      }),
    )
    expect(Schema.decodeUnknownSync(Message)(encoded).forwardedFromName).toBeNull()
    expect(Schema.decodeUnknownSync(Message)(encoded).deciderId).toBeNull()
  })

  it("decodes groups.create's answer from a server older than privacy with nobody skipped", () => {
    const success = NawahRpcs.requests.get("groups.create")!.successSchema
    const group = { id: "g_1", name: "Team", ownerId: "p_1", photoUpdatedAt: null, createdAt: 1 }
    const room = {
      id: "r_1",
      groupId: "g_1",
      sectionId: null,
      conversationId: "c_1",
      name: "general",
      topic: null,
      icon: null,
      position: 1,
      kind: "chat",
    }
    expect((Schema.decodeUnknownSync(success as never)({ group, room }) as { skipped: unknown }).skipped).toEqual([])
  })

  it("resolves a rule: deny wins, then allow, then base", () => {
    const rule = (base: "everybody" | "contacts" | "nobody", allow: string[] = [], deny: string[] = []) =>
      ({ base, allow, deny }) as never
    expect(ruleAllows(rule("everybody"), "p_x", false)).toBe(true)
    expect(ruleAllows(rule("everybody", [], ["p_x"]), "p_x", true)).toBe(false)
    expect(ruleAllows(rule("nobody", ["p_x"]), "p_x", false)).toBe(true)
    expect(ruleAllows(rule("nobody"), "p_x", true)).toBe(false)
    expect(ruleAllows(rule("contacts"), "p_x", true)).toBe(true)
    expect(ruleAllows(rule("contacts"), "p_x", false)).toBe(false)
    expect(ruleAllows(rule("contacts", ["p_x"], ["p_x"]), "p_x", true)).toBe(false)
  })

  it("rounds last seen to recently, week, month or long ago", () => {
    const day = 86_400_000
    expect(roundLastSeen(1000, 1000 + 3 * day)).toBe("recently")
    expect(roundLastSeen(1000, 1000 + 3 * day + 1)).toBe("week")
    expect(roundLastSeen(1000, 1000 + 7 * day)).toBe("week")
    expect(roundLastSeen(1000, 1000 + 30 * day)).toBe("month")
    expect(roundLastSeen(1000, 1000 + 31 * day)).toBe("long-ago")
  })
})
