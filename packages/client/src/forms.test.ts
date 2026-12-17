import { describe, expect, it } from "@effect/vitest"
import { botHandleInput, isBotHandle, isRoomName, roomNameInput } from "./forms.ts"

describe("forms", () => {
  it("room names are slugs of at most 40", () => {
    expect(roomNameInput("Design Review!")).toBe("design-review")
    expect(roomNameInput("x".repeat(50))).toHaveLength(40)
    expect(isRoomName("design-review")).toBe(true)
    expect(isRoomName("-lead")).toBe(false)
    expect(isRoomName("")).toBe(false)
  })

  it("Bot handles are 3–30 of a–z, 0–9 and _", () => {
    expect(botHandleInput("At-las_1")).toBe("atlas_1")
    expect(isBotHandle("ab")).toBe(false)
    expect(isBotHandle("atlas")).toBe(true)
  })
})
