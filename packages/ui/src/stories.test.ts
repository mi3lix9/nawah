import { assert, describe, it } from "@effect/vitest"
import { STORY_BACKGROUNDS, storyBackground } from "./stories.ts"

const light = (hex: string) =>
  [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0)

describe("story backgrounds", () => {
  it("has the 8 presets a story's background index names", () => {
    assert.strictEqual(STORY_BACKGROUNDS.length, 8)
  })
  it("draws a gradient, and falls back to the first for an unknown index", () => {
    assert.strictEqual(storyBackground(2), "linear-gradient(135deg, #bd5711, #d72675)")
    assert.strictEqual(storyBackground(99), storyBackground(0))
  })
  it("carries white text at 4.5:1 on every stop", () => {
    for (const stop of STORY_BACKGROUNDS.flat()) assert.isAtLeast(1.05 / (light(stop) + 0.05), 4.5, stop)
  })
})
