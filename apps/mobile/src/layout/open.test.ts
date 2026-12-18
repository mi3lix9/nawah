import { describe, expect, it } from "vitest"
import { chatOfPath, roomOfPath } from "./open.ts"

describe("pane paths", () => {
  it("reads a chat id only from /c/<id>", () => {
    expect(chatOfPath("/c/abc")).toBe("abc")
    expect(chatOfPath("/")).toBe(null)
    expect(chatOfPath("/c/abc/more")).toBe(null)
    expect(chatOfPath("/g/abc")).toBe(null)
  })

  it("reads a room id only for its own Group", () => {
    expect(roomOfPath("/g/g1/r/r1", "g1")).toBe("r1")
    expect(roomOfPath("/g/g2/r/r1", "g1")).toBe(null)
    expect(roomOfPath("/g/g1", "g1")).toBe(null)
    expect(roomOfPath("/g/g1/settings", "g1")).toBe(null)
  })
})
