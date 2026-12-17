import { describe, expect, it } from "@effect/vitest"
import type { ConversationMembers } from "@nawah/contracts"
import { fitsPhoto, memberOf, photoCache, photoKey, photoUri } from "./logic.ts"

const group = (photoUpdatedAt: number | null) => ({ id: "g_1", photoUpdatedAt })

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
  it("drops an old photo of the same Group, person or Bot when it changes", () => {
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

describe("people and Bot photos", () => {
  it("share the cache keys with Groups, apart by their prefixed ids", () => {
    expect(photoKey({ id: "p_sara", photoUpdatedAt: 1700 })).toBe("p_sara:1700")
    expect(photoKey({ id: "b_atlas", photoUpdatedAt: 1700 })).toBe("b_atlas:1700")
    expect(photoKey({ id: "p_sara", photoUpdatedAt: null })).toBeNull()
  })
  it("a message author is found among the conversation's people and Bots", () => {
    const sara = { id: "p_sara", photoUpdatedAt: 1 }
    const atlas = { id: "b_atlas", photoUpdatedAt: null }
    const members = {
      people: [{ person: sara }],
      bots: [{ bot: atlas }],
    } as unknown as ConversationMembers
    expect(memberOf(members, "p_sara")).toBe(sara)
    expect(memberOf(members, "b_atlas")).toBe(atlas)
    expect(memberOf(members, "p_gone")).toBeUndefined()
    expect(memberOf(undefined, "p_sara")).toBeUndefined()
  })
})
