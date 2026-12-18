import { describe, expect, it } from "vitest"
import { sizeClassFor } from "./size.ts"

describe("sizeClassFor", () => {
  it("splits at 600 and 840", () => {
    expect([0, 599, 600, 839, 840, 1400].map((w) => sizeClassFor(w))).toEqual([
      "phone",
      "phone",
      "foldable",
      "foldable",
      "tablet",
      "tablet",
    ])
  })

  it("keeps a phone on its side (compact height) to one pane", () => {
    expect(sizeClassFor(914, 411)).toBe("phone")
    expect(sizeClassFor(1280, 800)).toBe("tablet")
    expect(sizeClassFor(785, 981)).toBe("foldable")
  })
})
