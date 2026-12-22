import { it } from "@effect/vitest"
import { DEFAULT_GATES } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { TestApp } from "../../test/support.ts"
import { asksForOutside, BotGates } from "./BotGates.ts"

it("outsideCode always: an outside person's turn asks first; a member's keeps its mode", () => {
  expect(asksForOutside(DEFAULT_GATES, "x_1")).toBe(true)
  expect(asksForOutside(DEFAULT_GATES, "p_1")).toBe(false)
  expect(asksForOutside({ ...DEFAULT_GATES, outsideCode: "never" }, "x_1")).toBe(false)
})

it.layer(TestApp, { timeout: 120_000 })("BotGates", (it) => {
  it.effect("reads a Bot's gates through the Bot loader (the defaults until bots.gates exists)", () =>
    Effect.gen(function* () {
      const { bot } = yield* botWorld()
      expect(yield* (yield* BotGates).of(bot.id)).toEqual(DEFAULT_GATES)
    }),
  )
})
