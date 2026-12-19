import { describe, it } from "@effect/vitest"
import { assert } from "@effect/vitest"
import { Schema } from "effect"
import { FolderName, HomeRow } from "./index.ts"

describe("folders contract", () => {
  it("a home row from a server before mute decodes as not muted", () => {
    const row = Schema.decodeUnknownSync(HomeRow)({
      type: "group",
      group: { id: "g_1", name: "Acme", photoUpdatedAt: null, createdAt: 1, ownerId: "p_1" },
      unreadRooms: 0,
      mentioned: false,
      singleRoomConversationId: null,
      lastActivityAt: 1,
    })
    assert.strictEqual(row.mutedUntil, null)
  })

  it("a folder name has 1–12 characters and no space at either end", () => {
    const ok = Schema.is(FolderName)
    assert.isTrue(ok("Work"))
    assert.isTrue(ok("💼 My work"))
    assert.isFalse(ok(""))
    assert.isFalse(ok(" Work"))
    assert.isFalse(ok("Thirteen char"))
  })
})
