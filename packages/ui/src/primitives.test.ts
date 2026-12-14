import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { colorFor, dotLabel, initials } from "./primitives.ts"

describe("primitives", () => {
  it.effect("initials take the first and last word", () =>
    Effect.sync(() => {
      assert.strictEqual(initials("Ali Al-Shaikh"), "AS")
      assert.strictEqual(initials("atlas"), "A")
      assert.strictEqual(initials("Weekend trip 🏕️"), "WT")
      assert.strictEqual(initials(""), "?")
    }),
  )

  it.effect("colorFor is stable per name", () =>
    Effect.sync(() => {
      assert.strictEqual(colorFor("Nawah Team"), colorFor("Nawah Team"))
      assert.match(colorFor("x"), /^#[0-9a-f]{6}$/)
    }),
  )

  it.effect("dot labels are words, not colors", () =>
    Effect.sync(() => {
      assert.strictEqual(dotLabel("needs-you"), "Needs you")
      assert.strictEqual(dotLabel("dnd"), "Do not disturb")
    }),
  )
})
