import { assert, describe, it } from "@effect/vitest"
import { STORY_BACKGROUNDS, storyBackground } from "./stories.ts"

describe("story backgrounds", () => {
  it("has the 8 presets a story's background index names", () => {
    assert.strictEqual(STORY_BACKGROUNDS.length, 8)
  })
  it("draws a gradient, and falls back to the first for an unknown index", () => {
    assert.strictEqual(storyBackground(2), "linear-gradient(135deg, #f97316, #db2777)")
    assert.strictEqual(storyBackground(99), storyBackground(0))
  })
})
