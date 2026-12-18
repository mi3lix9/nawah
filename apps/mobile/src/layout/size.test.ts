import { describe, expect, it } from "vitest"
import { sizeClassFor } from "./size.ts"

describe("sizeClassFor", () => {
  it("splits at 600 and 840", () => {
    expect([0, 599, 600, 839, 840, 1400].map(sizeClassFor)).toEqual([
      "phone",
      "phone",
      "foldable",
      "foldable",
      "tablet",
      "tablet",
    ])
  })
})
