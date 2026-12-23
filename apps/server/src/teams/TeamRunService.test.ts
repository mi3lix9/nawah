import { it } from "@effect/vitest"
import type { TeamRunId } from "@nawah/contracts"
import { Effect, Exit } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { until, waitFor } from "../../test/bots.ts"
import { person, send, TestApp } from "../../test/support.ts"
import {
  annBot,
  benBot,
  finish,
  kickoff,
  replies,
  runsIn,
  settleBot,
  teamAs,
  teamWorld,
  turnsOf,
} from "../../test/teams.ts"
import { findBotThread } from "../mcp/mcp.ts"
import { callTeamTool } from "../mcp/teamTools.ts"
import type { Origin } from "../bots/threads.ts"
import { TeamRunService } from "./TeamRunService.ts"
import { updateTeamSettings } from "./TeamSettings.ts"

it.layer(TestApp, { timeout: 120_000 })("Team runs", (it) => {
  it.effect(
    "a finished reply that mentions a Bot of the same owner wakes it for the starter, asked by the author",
    () =>
      Effect.gen(function* () {
        const w = yield* teamWorld
        const root = yield* kickoff(w, w.ben)
        yield* finish(w, w.a.id, `Plan done. @${w.b.handle} build it`)
        yield* until(
          () => w.fake.starts().length,
          (k) => k === 2,
        )
        const [bTurn] = yield* turnsOf(w.b.id)
        // Ben started it: the step is his turn, at his level, and in the run.
        expect(bTurn).toMatchObject({ level: "user", askerId: w.ben.id })
        expect(bTurn!.teamRunId).not.toBeNull()
        const [run] = yield* runsIn(root.id)
        expect(run).toMatchObject({ id: bTurn!.teamRunId, state: "running", starterId: w.ben.id, maxSteps: 12 })
        // The handed-off reply carries "asked by".
        const bReply = (yield* replies(w.ben, root.id)).find(
          (m) => m.authorId === (w.b.id as string) && m.kind === "bot-reply",
        )
        expect(bReply?.askedBy).toBe(w.a.id)
        const aReply = (yield* replies(w.ben, root.id)).find(
          (m) => m.authorId === (w.a.id as string) && m.kind === "bot-reply",
        )
        expect(aReply?.askedBy).toBeNull()
        expect(aReply?.mentions.map((m) => m.memberId)).toEqual([w.b.id])

        const got = yield* (yield* teamAs(w.ben.id))["teamRuns.get"]({ conversationId: w.cid, rootMessageId: root.id })
        expect(got?.steps.map((s) => [s.botId, s.askedBy])).toEqual([
          [w.a.id, null],
          [w.b.id, w.a.id],
        ])
        // B answers without handing on: the run is done.
        yield* finish(w, w.b.id, "Built.")
        yield* waitFor(runsIn(root.id), (r) => r[0]?.state === "done")
      }),
  )

  it.effect("every step runs at the starter's level: a user's run can't reach the owner's caps", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      yield* kickoff(w, w.ben)
      yield* finish(w, w.a.id, `@${w.b.handle} go`)
      yield* until(
        () => w.fake.starts().length,
        (k) => k === 2,
      )
      // A user's cap is approval-required; the Bot's own mode (what its owner gets) is auto.
      expect(w.fake.starts()[1]).toMatchObject({ runtimeMode: "approval-required" })
      expect((yield* turnsOf(w.b.id))[0]).toMatchObject({ level: "user", askerId: w.ben.id })

      // The same chain started by the owner runs at owner.
      yield* finish(w, w.b.id, "ok")
      yield* kickoff(w, w.owner)
      yield* finish(w, w.a.id, `@${w.b.handle} go`)
      yield* until(
        () => w.fake.starts().length,
        (k) => k === 4,
      )
      expect(w.fake.starts()[3]).toMatchObject({ runtimeMode: "auto" })
      expect((yield* turnsOf(w.b.id))[1]).toMatchObject({ level: "owner", askerId: w.owner.id })

      // An MCP call from the step is scoped like the starter's own turn.
      const sql = yield* SqlClient.SqlClient
      // The T3 thread is saved once the start result came back.
      const [t] = yield* waitFor(
        sql<{ t3ThreadId: string | null }>`
          SELECT t3_thread_id FROM bot_turns WHERE bot_id = ${w.b.id} AND level = 'owner'`,
        (r) => r[0]?.t3ThreadId != null,
      )
      const found = yield* findBotThread(w.connectorId, t!.t3ThreadId!)
      expect(found).toMatchObject({ ownerAsked: true, level: "owner", askerId: w.owner.id })
    }),
  )

  it.effect("a turn with someone else's words never joins the owner's open run", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      const teams = yield* TeamRunService
      const root = yield* kickoff(w, w.owner)
      const author = w.fake.starts()[0]!.turnId
      yield* finish(w, w.a.id, `@${w.b.handle} go`)
      const [open] = yield* waitFor(runsIn(root.id), (r) => r[0]?.state === "running")
      const reply = (yield* replies(w.owner, root.id)).find((m) => m.kind === "bot-reply")!
      const handoff = (origin: Origin, level: "owner" | "user") =>
        teams.handoff({
          conversationId: w.cid,
          messageId: reply.id,
          threadRootId: root.id,
          authorBotId: w.a.id,
          turnId: author,
          level,
          askerId: w.owner.id,
          teamRunId: null,
          origin,
          contactId: null,
        })
      expect((yield* handoff("person", "owner"))[0]!.team).toMatchObject({ runId: open!.id, level: "owner" })
      const [theirs] = yield* handoff("webhook", "user")
      expect(theirs!.team).toMatchObject({ level: "user", origin: "webhook" })
      expect(theirs!.team.runId).not.toBe(open!.id)
    }),
  )

  it.effect("a user's run stays at user level even at a Bot the starter owns", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      const ben = yield* benBot(w)
      yield* updateTeamSettings(ben.bot.id, { askAccess: "group" })
      // Ben asks Ann's Bot (user level), which hands work to Ben's own Bot.
      yield* kickoff(w, w.ben)
      yield* finish(w, w.a.id, `@${ben.bot.handle} go`)
      yield* until(
        () => ben.fake.starts().length,
        (k) => k === 1,
      )
      // Ben owns that Bot, but the run started at user: the step can't climb back to owner.
      expect((yield* turnsOf(ben.bot.id))[0]).toMatchObject({ level: "user", askerId: w.ben.id })
    }),
  )

  it.effect("askAccess decides who may wake a Bot: none, mine (same owner), group (shares a Group)", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      const ben = yield* benBot(w)
      // none: nobody wakes B.
      yield* updateTeamSettings(w.b.id, { askAccess: "none" })
      const root = yield* kickoff(w, w.owner)
      yield* finish(w, w.a.id, `@${w.b.handle} and @${ben.bot.handle} go`)
      yield* settleBot(w.b.id)
      yield* settleBot(ben.bot.id)
      // mine (the default) keeps Ben's Bot out: another owner's.
      expect(w.fake.starts().length).toBe(1)
      expect(ben.fake.starts().length).toBe(0)
      expect(yield* runsIn(root.id)).toEqual([])

      // group: any Bot sharing a Group may ask it.
      yield* updateTeamSettings(ben.bot.id, { askAccess: "group" })
      yield* kickoff(w, w.owner, "again")
      yield* finish(w, w.a.id, `@${ben.bot.handle} go`)
      yield* until(
        () => ben.fake.starts().length,
        (k) => k === 1,
      )
      // Ann is a member to Ben's Bot: a user-level step on Ben's computer.
      expect((yield* turnsOf(ben.bot.id))[0]).toMatchObject({ level: "user", askerId: w.owner.id })
    }),
  )

  it.effect("a Bot never wakes itself, and a Bot that isn't a member isn't woken", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      const outsider = yield* annBot(w, false)
      const root = yield* kickoff(w, w.owner)
      yield* finish(w, w.a.id, `@${w.a.handle} me again, and @${outsider.handle}`)
      yield* settleBot(w.a.id)
      yield* settleBot(outsider.id)
      expect(w.fake.starts().length).toBe(1)
      expect(yield* turnsOf(outsider.id)).toEqual([])
      expect(yield* runsIn(root.id)).toEqual([])
    }),
  )

  it.effect("botsPerMessage wakes only the first mentioned Bots", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      const extra = yield* annBot(w, true)
      yield* updateTeamSettings(w.a.id, { teamLimits: { steps: 12, botsPerMessage: 1, pingPong: 3 } })
      yield* kickoff(w, w.owner)
      yield* finish(w, w.a.id, `@${w.b.handle} and @${extra.handle} both go`)
      yield* until(
        () => w.fake.starts().length,
        (k) => k === 2,
      )
      yield* settleBot(extra.id)
      expect(yield* turnsOf(extra.id)).toEqual([])
      expect((yield* turnsOf(w.b.id)).length).toBe(1)
    }),
  )

  it.effect("past the steps limit the run waits; only its starter may Continue, which wakes the held Bot", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      yield* updateTeamSettings(w.a.id, { teamLimits: { steps: 2, botsPerMessage: 3, pingPong: 3 } })
      const root = yield* kickoff(w, w.ben)
      yield* finish(w, w.a.id, `@${w.b.handle} build`)
      yield* until(
        () => w.fake.starts().length,
        (k) => k === 2,
      )
      yield* finish(w, w.b.id, `@${w.a.handle} review it`)
      yield* settleBot(w.a.id)
      expect(w.fake.starts().length).toBe(2)
      const [run] = yield* waitFor(runsIn(root.id), (r) => r[0]?.state === "limit")
      const notice = (yield* replies(w.ben, root.id)).find((m) => m.kind === "system")
      expect(notice?.ref).toBe(`team-limit:${run!.id}`)

      const exit = yield* Effect.exit((yield* teamAs(w.owner.id))["teamRuns.continue"]({ runId: run!.id as TeamRunId }))
      expect(Exit.isFailure(exit) && JSON.stringify(exit.cause)).toContain("Forbidden")

      const continued = yield* (yield* teamAs(w.ben.id))["teamRuns.continue"]({ runId: run!.id as TeamRunId })
      expect(continued).toMatchObject({ state: "running", maxSteps: 4 })
      yield* until(
        () => w.fake.starts().length,
        (k) => k === 3,
      )
      expect((yield* turnsOf(w.a.id)).at(-1)).toMatchObject({ teamRunId: run!.id, level: "user", askerId: w.ben.id })
    }),
  )

  it.effect("pingPong stops two Bots handing back and forth", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      yield* updateTeamSettings(w.a.id, { teamLimits: { steps: 12, botsPerMessage: 3, pingPong: 1 } })
      const root = yield* kickoff(w, w.owner)
      yield* finish(w, w.a.id, `@${w.b.handle} your turn`)
      yield* until(
        () => w.fake.starts().length,
        (k) => k === 2,
      )
      yield* finish(w, w.b.id, `@${w.a.handle} yours`)
      yield* until(
        () => w.fake.starts().length,
        (k) => k === 3,
      )
      yield* finish(w, w.a.id, `@${w.b.handle} yours again`)
      yield* settleBot(w.b.id)
      expect(w.fake.starts().length).toBe(3)
      yield* waitFor(runsIn(root.id), (r) => r[0]?.state === "limit")
    }),
  )

  it.effect("a person writing in the Thread ends its run", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      const root = yield* kickoff(w, w.ben)
      yield* finish(w, w.a.id, `@${w.b.handle} build`)
      yield* until(
        () => w.fake.starts().length,
        (k) => k === 2,
      )
      expect((yield* runsIn(root.id))[0]?.state).toBe("running")
      yield* send(w.ben.id, w.cid, "hold on, change of plan", { threadRootId: root.id })
      yield* waitFor(runsIn(root.id), (r) => r[0]?.state === "done")
      // A handoff after that starts a new run.
      yield* finish(w, w.b.id, `@${w.a.handle} check this`)
      yield* until(
        () => w.fake.starts().length,
        (k) => k === 3,
      )
      const runs = yield* runsIn(root.id)
      expect(runs.map((r) => r.state)).toEqual(["done", "running"])
      expect(runs[1]!.starterId).toBe(w.ben.id)
    }),
  )

  it.effect("stop: the starter, a Bot owner in it or a room admin stops every turn of the run; others can't", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      const root = yield* kickoff(w, w.owner)
      yield* finish(w, w.a.id, `@${w.b.handle} build`)
      yield* until(
        () => w.fake.starts().length,
        (k) => k === 2,
      )
      const [run] = yield* runsIn(root.id)
      const runId = run!.id as TeamRunId
      // Ben is a member, but not the starter, an owner of a Bot in it, or an admin.
      const denied = yield* Effect.exit((yield* teamAs(w.ben.id))["teamRuns.stop"]({ runId }))
      expect(Exit.isFailure(denied) && JSON.stringify(denied.cause)).toContain("Forbidden")
      const stranger = yield* person("zed")
      const hidden = yield* Effect.exit((yield* teamAs(stranger.id))["teamRuns.stop"]({ runId }))
      expect(Exit.isFailure(hidden) && JSON.stringify(hidden.cause)).toContain("NotFound")

      const stopped = yield* (yield* teamAs(w.owner.id))["teamRuns.stop"]({ runId })
      expect(stopped.state).toBe("stopped")
      yield* waitFor(turnsOf(w.b.id), (t) => t[0]?.state === "stopped")
      // A stopped run hands nothing on, and Continue doesn't revive it.
      const again = yield* Effect.exit((yield* teamAs(w.owner.id))["teamRuns.continue"]({ runId }))
      expect(Exit.isFailure(again)).toBe(true)
    }),
  )

  it.effect("bots_roster lists who the Bot may ask; bots_ask hands a task on in the Thread", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      yield* updateTeamSettings(w.b.id, { role: "Builds front-end code" })
      const root = yield* kickoff(w, w.ben)
      const sql = yield* SqlClient.SqlClient
      const [t] = yield* waitFor(
        sql<{ t3ThreadId: string | null }>`SELECT t3_thread_id FROM bot_turns WHERE bot_id = ${w.a.id}`,
        (r) => r[0]?.t3ThreadId != null,
      )
      const thread = (yield* findBotThread(w.connectorId, t!.t3ThreadId!))!
      const roster = yield* callTeamTool(thread, "bots_roster", {})
      expect(roster).toEqual({
        ok: true,
        value: [{ botId: w.b.id, handle: w.b.handle, displayName: "Builder", role: "Builds front-end code" }],
      })
      const refused = yield* callTeamTool(thread, "bots_ask", { handle: "nobody", task: "x" })
      expect(refused.ok).toBe(false)

      const asked = yield* callTeamTool(thread, "bots_ask", { handle: w.b.handle, task: "build the page" })
      expect(asked.ok).toBe(true)
      yield* until(
        () => w.fake.starts().length,
        (k) => k === 2,
      )
      expect(w.fake.starts()[1]!.text).toContain("build the page")
      expect((yield* turnsOf(w.b.id))[0]).toMatchObject({ level: "user", askerId: w.ben.id })
      expect((yield* runsIn(root.id))[0]?.starterId).toBe(w.ben.id)
      // The prompt of A had its roster and the rule.
      expect(w.fake.starts()[0]!.text).toContain(`Bots you can ask:\n@${w.b.handle} — Builds front-end code`)
      expect(w.fake.starts()[0]!.text).toContain("Mention a Bot only to hand it work.")
    }),
  )
})
