import { it } from "@effect/vitest"
import { DEFAULT_GATES } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { TestApp } from "../../test/support.ts"
import { BotGates, outsideTurnMode } from "./BotGates.ts"

it("outsideCode always: an outside person's turn asks first; a member's keeps its mode", () => {
  expect(outsideTurnMode(DEFAULT_GATES, "x_1", "full-access")).toBe("approval-required")
  expect(outsideTurnMode(DEFAULT_GATES, "p_1", "full-access")).toBe("full-access")
  expect(outsideTurnMode({ ...DEFAULT_GATES, outsideCode: "never" }, "x_1", "auto")).toBe("auto")
})

it.layer(TestApp, { timeout: 120_000 })("BotGates", (it) => {
  it.effect("reads a Bot's gates through the Bot loader (the defaults until bots.gates exists)", () =>
    Effect.gen(function* () {
      const { bot } = yield* botWorld()
      expect(yield* (yield* BotGates).of(bot.id)).toEqual(DEFAULT_GATES)
    }),
  )
})
