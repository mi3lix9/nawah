import { describe, expect, it } from "vitest"
import { isFullOnPhone } from "./sheets.ts"

describe("isFullOnPhone", () => {
  it("matches only the Group's settings sheets", () => {
    expect(isFullOnPhone("/g/g1/settings")).toBe(true)
    expect(isFullOnPhone("/g/g1/add-room")).toBe(true)
    expect(isFullOnPhone("/g/g1/menu")).toBe(false)
    expect(isFullOnPhone("/forward")).toBe(false)
    expect(isFullOnPhone("/g/g1/r/settings")).toBe(false)
  })
})
