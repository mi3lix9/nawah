import { describe, expect, it } from "vitest"
import { base, type Gradient } from "../palette.ts"
import { barColor, isDark, mix } from "./tint.ts"

describe("tint", () => {
  it("mixes two colors", () => {
    expect(mix("#000000", "#ffffff", 0)).toBe("#000000")
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080")
    expect(mix("#ff0000", "#0000ff", 1)).toBe("#0000ff")
  })

  it("tells dark from light", () => {
    expect(isDark(base.dark.bg)).toBe(true)
    expect(isDark(base.light.bg)).toBe(false)
    expect(isDark("#2a77c5")).toBe(true)
  })

  it("tints the page with the wallpaper, else uses the surface", () => {
    expect(barColor(base.light, null)).toBe(base.light.surface)
    const wall = { colors: ["#ff0000", "#00ff00"] } as unknown as Gradient
    expect(barColor({ ...base.light, bg: "#ffffff" }, wall)).toBe(mix("#ffffff", "#ff0000", 0.18))
  })
})
