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
  PERMISSIONS,
  RoomWithUnread,
  ROOM_FLAGS,
  toBits,
} from "../src/index.ts"

describe("permissions", () => {
  it("has the 20 flags of the spec, with the bit positions stored data depends on", () => {
    expect(PERMISSIONS).toHaveLength(20)
    expect(new Set(PERMISSIONS).size).toBe(20)
    // Stored as int8: these never move.
    expect(PERMISSIONS.indexOf("Administrator")).toBe(0)
    expect(PERMISSIONS.indexOf("ViewRoom")).toBe(7)
    expect(PERMISSIONS.indexOf("UseBots")).toBe(17)
    expect(PERMISSIONS.indexOf("ManageBots")).toBe(19)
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
    expect(ROOM_FLAGS).toHaveLength(11)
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
