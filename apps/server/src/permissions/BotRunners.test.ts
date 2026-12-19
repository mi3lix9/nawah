import { it } from "@effect/vitest"
import type { BotId } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { person, TestApp } from "../../test/support.ts"
import { BotRunners } from "./BotRunners.ts"

it.layer(TestApp, { timeout: 120_000 })("BotRunners", (it) => {
  it.effect("today every turn runs on the owner's computer, whoever asked", () =>
    Effect.gen(function* () {
      const runners = yield* BotRunners
      const w = yield* botWorld()
      const ben = yield* person("ben")
      for (const asker of [w.owner.id, ben.id])
        expect(yield* runners.pick(w.bot.id, asker)).toEqual({
          connectorId: w.connectorId,
          runnerPersonId: null,
          runner: null,
        })
      expect((yield* Effect.flip(runners.pick("b_nope" as BotId, ben.id)))._tag).toBe("NotFound")
    }),
  )
})
