import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { Colors } from "../../../theme.ts"
import { fillOn, isDark } from "./tint.ts"

const colors = (bubbleMe: string) =>
  ({ bubbleMe, bubbleMeInk: "#ffffff", accent: "#2a77c5", accentInk: "#ffffff" }) as unknown as Colors

describe("fillOn", () => {
  it.effect("keeps the accent on others' bubbles and on a pale bubble of mine", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(fillOn(colors("#effdde"), true), { fill: "#2a77c5", on: "#ffffff" })
      assert.deepStrictEqual(fillOn(colors("#2b5278"), false), { fill: "#2a77c5", on: "#ffffff" })
    }),
  )

  it.effect("uses my bubble's own ink on a strong bubble, where the accent would vanish", () =>
    Effect.sync(() => assert.deepStrictEqual(fillOn(colors("#2b5278"), true), { fill: "#ffffff", on: "#2b5278" })),
  )

  it.effect("isDark: by luminance; formats it can't read count as light", () =>
    Effect.sync(() => {
      assert.isTrue(isDark("#000000"))
      assert.isTrue(isDark("#2b5278"))
      assert.isFalse(isDark("#effdde"))
      assert.isFalse(isDark("rgba(0,0,0,1)"))
    }),
  )
})
