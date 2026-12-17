import { describe, expect, it } from "@effect/vitest"
import type { InboxItem } from "@nawah/contracts"
import { inboxTarget } from "./target.ts"

const item = (o: Partial<Record<"conversationId" | "groupId", string | null>>) =>
  ({ conversationId: null, groupId: null, ...o }) as unknown as InboxItem
const room = { groupId: "g_1", roomId: "r_2" }
const chat = { groupId: null, roomId: null }

describe("inboxTarget", () => {
  it("a room message opens its room, even when the item names no Group (mentions don't)", () => {
    expect(inboxTarget(item({ conversationId: "c_room" }), room)).toBe("/g/g_1/r/r_2")
    expect(inboxTarget(item({ groupId: "g_1", conversationId: "c_room" }), room)).toBe("/g/g_1/r/r_2")
  })
  it("a chat message opens the chat", () => {
    expect(inboxTarget(item({ conversationId: "c_1" }), chat)).toBe("/c/c_1")
  })
  it("a Group item without a conversation opens the Group; nothing opens nothing", () => {
    expect(inboxTarget(item({ groupId: "g_1" }), null)).toBe("/g/g_1")
    expect(inboxTarget(item({}), null)).toBeNull()
  })
})
