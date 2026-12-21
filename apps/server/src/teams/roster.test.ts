import { it } from "@effect/vitest"
import type { BotId } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { TestApp } from "../../test/support.ts"
import { annBot, benBot, teamWorld } from "../../test/teams.ts"
import { rosterBlock, rosterFor, TEAM_RULE } from "./roster.ts"
import { updateTeamSettings } from "./TeamSettings.ts"

const ids = (entries: ReadonlyArray<{ botId: BotId }>) => entries.map((e) => e.botId).sort()

it.layer(TestApp, { timeout: 120_000 })("Team roster", (it) => {
  it.effect("lists the members a Bot may ask, by their askAccess, never itself", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      const outsider = yield* annBot(w, false)
      const ben = yield* benBot(w)
      yield* updateTeamSettings(w.b.id, { role: "Builds front-end code" })
      // B (mine, same owner) is on it; Ben's Bot (mine, another owner) and a Bot outside the room are not.
      const roster = yield* rosterFor(w.a.id, w.cid)
      expect(roster).toEqual([
        { botId: w.b.id, handle: w.b.handle, displayName: "Builder", role: "Builds front-end code" },
      ])
      // Ben's Bot opens to group: A shares the Group with it.
      yield* updateTeamSettings(ben.bot.id, { askAccess: "group" })
      expect(ids(yield* rosterFor(w.a.id, w.cid))).toEqual([w.b.id, ben.bot.id].sort())
      // Ben's Bot asks: B (mine) refuses another owner's Bot, A too.
      expect(yield* rosterFor(ben.bot.id, w.cid)).toEqual([])
      // none: nobody may ask B.
      yield* updateTeamSettings(w.b.id, { askAccess: "none" })
      expect(ids(yield* rosterFor(w.a.id, w.cid))).toEqual([ben.bot.id])
      // Without a conversation: every conversation they share (the outsider shares none with A).
      yield* updateTeamSettings(w.b.id, { askAccess: "mine" })
      expect(ids(yield* rosterFor(w.a.id))).toEqual([w.b.id, ben.bot.id].sort())
      expect(ids(yield* rosterFor(w.a.id))).not.toContain(outsider.id)
    }),
  )
})

it("rosterBlock lists handles with roles and ends with the team rule", () => {
  expect(rosterBlock([])).toBe("")
  expect(
    rosterBlock([
      { botId: "b_1" as BotId, handle: "coder", displayName: "Coder", role: "Builds front-end code\nand more" },
      { botId: "b_2" as BotId, handle: "qa", displayName: "QA", role: "" },
    ]),
  ).toBe(`Bots you can ask:\n@coder — Builds front-end code and more\n@qa (QA)\n${TEAM_RULE}`)
})
