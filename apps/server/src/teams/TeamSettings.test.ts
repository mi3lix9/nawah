import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { TestApp } from "../../test/support.ts"
import { SqlClient } from "effect/sql"
import { loadBots } from "../bots/rows.ts"
import { updateTeamSettings } from "./TeamSettings.ts"

it.layer(TestApp, { timeout: 60_000 })("Team settings", (it) => {
  it.effect("saves role, askAccess and teamLimits; left-out keys stay", () =>
    Effect.gen(function* () {
      const { bot } = yield* botWorld()
      const sql = yield* SqlClient.SqlClient
      const read = Effect.map(loadBots(sql, [bot.id], null), (r) => r[0]!.bot)
      expect(yield* read).toMatchObject({
        role: "",
        askAccess: "mine",
        teamLimits: { steps: 12, botsPerMessage: 3, pingPong: 3 },
      })
      yield* updateTeamSettings(bot.id, { role: "  Reviews pull requests ", askAccess: "group" })
      yield* updateTeamSettings(bot.id, { teamLimits: { steps: 4, botsPerMessage: 1, pingPong: 2 } })
      expect(yield* read).toMatchObject({
        role: "Reviews pull requests",
        askAccess: "group",
        teamLimits: { steps: 4, botsPerMessage: 1, pingPong: 2 },
      })
    }),
  )
})
