import { it } from "@effect/vitest"
import {
  DEFAULT_GATES,
  type ApprovalId,
  type AutomationDraft,
  type AutomationId,
  type BotId,
  type PersonId,
  type SessionId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld, until, waitFor } from "../test/bots.ts"
import { connect, connectionsApp } from "../test/connections.ts"
import { done, runsIn, teamWorld, turnRow } from "../test/teams.ts"
import { CurrentPerson } from "./auth/CurrentPerson.ts"
import { schedulerRound } from "./automations/AutomationScheduler.ts"
import { AutomationService } from "./automations/AutomationService.ts"
import { ApprovalService } from "./bots/ApprovalService.ts"
import { Bot } from "./bots/Bot.ts"
import { OutsideInbox } from "./connections/OutsideInbox.ts"
import { GroupService } from "./groups/GroupService.ts"
import { automationHandlers } from "./rpc/automationHandlers.ts"

// The proactive-Bots platform wired together (specs/bot-platform/SPEC.md): automations, teams, gates and Connections
// meeting in one flow each, through the real Bot entity and a fake connector.

const app = connectionsApp()

const draft = (over: Partial<AutomationDraft>): AutomationDraft => ({
  name: "Support desk",
  enabled: true,
  when: { _tag: "webhook" },
  prompt: "Answer the customer kindly",
  target: { _tag: "in-place" },
  activeHours: null,
  timeZone: "UTC",
  thread: "fresh",
  skipIfNothingNew: false,
  ...over,
})

const agentsAs = (personId: PersonId) =>
  automationHandlers.pipe(Effect.provideService(CurrentPerson, { personId, sessionId: "test" as SessionId }))

const runsOf = (id: AutomationId) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{ id: string; outcome: string; reason: string; messageId: string | null; placeThreadRootId: string | null }>`
      SELECT id, outcome, reason, message_id, place_thread_root_id FROM automation_runs WHERE automation_id = ${id}
      ORDER BY started_at, id`.pipe(Effect.orDie),
  )

const messageRow = (id: string) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{ body: string; threadRootId: string | null; via: string | null; visibility: string; kind: string }>`
      SELECT body, thread_root_id, via, visibility, kind FROM messages WHERE id = ${id}`.pipe(
      Effect.map((r) => r[0]!),
      Effect.orDie,
    ),
  )

const webhookIn = (from: string, text: string, id?: string) => ({
  externalId: from,
  address: from,
  name: from.toUpperCase(),
  text,
  threadKey: `thread:${from}`,
  ...(id ? { externalMessageId: id } : {}),
})

/** Ann's Bot (answers only mentions) in a Group room with a webhook Connection and a `connection` automation. */
const supportDesk = Effect.gen(function* () {
  const w = yield* botWorld("mention")
  const groups = yield* GroupService
  const automations = yield* AutomationService
  const { group, room } = yield* groups.create(w.owner.id, "Shop", "general", [])
  yield* groups.addBot(w.owner.id, group.id, w.bot.id)
  const conn = yield* connect(w.owner.id, group.id, room.id, "webhook")
  const auto = yield* automations.save(
    w.owner.id,
    w.bot.id,
    null,
    draft({ when: { _tag: "connection", connectionId: conn.id } }),
  )
  return { ...w, group, room, conn, auto }
})

it.layer(app.layer, { timeout: 120_000 })("the Bot platform wired together", (it) => {
  it.effect("(a) an outside message through a webhook Connection runs a connection automation in their Thread", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const { bot, fake, conn, auto } = yield* supportDesk

      const first = yield* inbox.receive(conn.id, webhookIn("omar", "Where is my order?", "w-1"))
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      const start = fake.starts()[0]!
      expect(start.text).toMatch(/^Woken by: Support desk \(New message from OMAR\)\n\nAnswer the customer kindly/)
      expect(start.text).toContain("Payload:\nWhere is my order?")
      // The gates line: promises and spending always, a reply going outside when unsure (the default gates).
      expect(start.text).toContain("Always ask your owner with approvals_request before promising")
      expect(start.text).toContain("when you aren't sure about replying to an outside person")
      // Started by an outside person: the outsideCode gate (always by default) asks before running code.
      expect(start.runtimeMode).toBe("approval-required")
      // The same message again (a resend) queues nothing more.
      yield* inbox.receive(conn.id, webhookIn("omar", "Where is my order?", "w-1"))
      expect(yield* runsOf(auto.id)).toHaveLength(1)

      yield* fake.emit(bot.id, done("It ships tomorrow, Omar"))
      const [run] = yield* waitFor(runsOf(auto.id), (r) => r[0]?.outcome === "posted")
      expect(run).toMatchObject({ reason: "New message from OMAR", placeThreadRootId: first.rootMessageId })
      // The reply is in the contact's Thread, went out through the webhook, and the Bot now owns the Thread.
      const reply = yield* waitFor(messageRow(run!.messageId!), (m) => m.via !== null)
      expect(reply).toMatchObject({
        body: "It ships tomorrow, Omar",
        threadRootId: first.rootMessageId,
        via: "webhook",
        kind: "bot-reply",
      })
      const sql = yield* SqlClient.SqlClient
      const [root] = yield* sql<{ owner: string | null }>`
        SELECT thread_owner AS owner FROM messages WHERE id = ${first.rootMessageId}`
      expect(root!.owner).toBe(bot.id)

      // Next message: OutsideInbox wakes the Thread's Bot owner; its automation doesn't answer it a second time.
      yield* inbox.receive(conn.id, webhookIn("omar", "Thanks! And the invoice?", "w-2"))
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(fake.starts()[1]!.text).not.toMatch(/^Woken by/)
      yield* fake.emit(bot.id, done("Sent to your email"))
      yield* waitFor(turnRow(fake.starts()[1]!.turnId), (r) => r?.endedAt != null)
      expect(yield* runsOf(auto.id)).toHaveLength(1)
    }),
  )

  it.effect("(b) a wake turn's reply that @mentions another Bot of the owner starts a team run the owner started", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const w = yield* teamWorld
      const auto = yield* automations.save(
        w.owner.id,
        w.a.id,
        null,
        draft({
          name: "Release check",
          when: { _tag: "interval", minutes: 60 },
          target: { _tag: "conversation", conversationId: w.cid },
        }),
      )
      yield* automations.runNow(w.owner.id, auto.id, null)
      yield* schedulerRound
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      yield* w.fake.emit(w.a.id, done(`@${w.b.handle} please build the release page`))
      // b is woken as a team step.
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
      const [run] = yield* waitFor(runsOf(auto.id), (r) => r[0]?.outcome === "posted")
      const reply = yield* messageRow(run!.messageId!)
      const rootId = reply.threadRootId!
      const [teamRun] = yield* waitFor(runsIn(rootId), (r) => r.length === 1)
      expect(teamRun!.starterId).toBe(w.owner.id)
      const step = yield* turnRow(w.fake.starts()[1]!.turnId)
      expect(step).toMatchObject({ botId: w.b.id, teamRunId: teamRun!.id, askerId: w.owner.id })

      yield* w.fake.emit(w.b.id, done("Done: the page is up"))
      yield* waitFor(turnRow(w.fake.starts()[1]!.turnId), (r) => r?.endedAt != null)
      // b's activity shows the run; only the owner sees it.
      const activity = yield* (yield* agentsAs(w.owner.id))["agents.activity"]({ botId: w.b.id })
      expect(activity.teamRuns.map((r) => r.id)).toEqual([teamRun!.id])
      expect(activity.teamRuns[0]!.steps.some((s) => s.botId === w.b.id)).toBe(true)
      const denied = yield* (yield* agentsAs(w.ben.id))["agents.activity"]({ botId: w.b.id }).pipe(Effect.flip)
      expect(["NotFound", "Forbidden"]).toContain(denied._tag)
    }),
  )

  it.effect(
    "(c) sendOutside always: a Bot's reply in an outside Thread waits as an Approval, goes out when allowed",
    () =>
      Effect.gen(function* () {
        const inbox = yield* OutsideInbox
        const sql = yield* SqlClient.SqlClient
        const { owner, bot, fake, conn, auto } = yield* supportDesk
        app.gates.set(bot.id, { ...DEFAULT_GATES, sendOutside: "always" })

        const first = yield* inbox.receive(conn.id, webhookIn("zara", "Can I get a refund?"))
        yield* until(
          () => fake.starts().length,
          (n) => n === 1,
        )
        // The server holds this reply itself, so the prompt doesn't ask the Bot to decide.
        expect(fake.starts()[0]!.text).not.toContain("replying to an outside person")
        yield* fake.emit(bot.id, done("Yes, refunded"))
        const [run] = yield* waitFor(runsOf(auto.id), (r) => r[0]?.outcome === "posted")
        const replyId = run!.messageId!
        const [approval] = yield* waitFor(
          sql<{ id: string; state: string }>`
          SELECT id, state FROM approvals WHERE tool = 'send-outside' AND t3_request_id = ${replyId}`,
          (r) => r.length === 1,
        )
        expect(approval!.state).toBe("pending")
        expect(yield* messageRow(replyId)).toMatchObject({ threadRootId: first.rootMessageId, via: null })
        const [delivered] = yield* sql<{ n: number }>`
        SELECT count(*)::int AS n FROM outside_deliveries WHERE message_id = ${replyId}`
        expect(delivered!.n).toBe(0)

        const allowed = yield* (yield* Bot.client)(bot.id).Decide({
          approvalId: approval!.id as ApprovalId,
          decision: "allow-once",
          actor: owner.id,
        })
        expect(allowed.state).toBe("allowed")
        expect(yield* messageRow(replyId)).toMatchObject({ via: "webhook", visibility: "all" })
      }),
  )

  it.effect("(d) agents.updateBot saves role, askAccess and teamLimits; the roster shows the role", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      const owner = yield* agentsAs(w.owner.id)
      const teamLimits = { steps: 5, botsPerMessage: 2, pingPong: 1 }
      const updated = yield* owner["agents.updateBot"]({
        botId: w.b.id,
        role: "Builds front-end pages",
        askAccess: "mine",
        teamLimits,
      })
      expect(updated).toMatchObject({ role: "Builds front-end pages", askAccess: "mine", teamLimits })
      expect(yield* owner["agents.roster"]({ botId: w.a.id })).toEqual([
        { botId: w.b.id, handle: w.b.handle, displayName: w.b.displayName, role: "Builds front-end pages" },
      ])
      // Nobody may ask b any more: a's roster is empty.
      yield* owner["agents.updateBot"]({ botId: w.b.id, askAccess: "none" })
      expect(yield* owner["agents.roster"]({ botId: w.a.id })).toEqual([])
      // Only the owner reads a Bot's roster.
      const ben = yield* agentsAs(w.ben.id)
      const denied = yield* ben["agents.roster"]({ botId: w.a.id as BotId }).pipe(Effect.flip)
      expect(["NotFound", "Forbidden"]).toContain(denied._tag)
    }),
  )

  it.effect(
    "(e) proactivePost always: an approved in-place post in an outside Thread goes out through the Connection",
    () =>
      Effect.gen(function* () {
        const inbox = yield* OutsideInbox
        const automations = yield* AutomationService
        const approvals = yield* ApprovalService
        const { owner, bot, fake, conn, auto } = yield* supportDesk
        yield* automations.updateBot(owner.id, bot.id, { gates: { ...DEFAULT_GATES, proactivePost: "always" } })

        const first = yield* inbox.receive(conn.id, webhookIn("lina", "Is the shop open on Friday?", "w-e1"))
        yield* until(
          () => fake.starts().length,
          (n) => n === 1,
        )
        yield* fake.emit(bot.id, done("Yes, 10:00 to 18:00"))
        yield* waitFor(runsOf(auto.id), (r) => r[0]?.outcome === "posted")
        const [pending] = yield* waitFor(approvals.pending(owner.id), (r) => r.some((a) => a.tool === "post"))
        yield* (yield* Bot.client)(bot.id).Decide({ approvalId: pending!.id, decision: "allow-once", actor: owner.id })

        const sql = yield* SqlClient.SqlClient
        const [posted] = yield* waitFor(
          sql<{ id: string; via: string | null }>`
          SELECT id, via FROM messages WHERE thread_root_id = ${first.rootMessageId} AND kind = 'bot-reply'
            AND body = 'Yes, 10:00 to 18:00'`,
          (r) => r[0]?.via != null,
        )
        expect(posted!.via).toBe("webhook")
        const [delivered] = yield* sql<{ n: number }>`
        SELECT count(*)::int AS n FROM outside_deliveries WHERE message_id = ${posted!.id}`
        expect(delivered!.n).toBe(1)
      }),
  )

  it.effect("(f) two messages starting one contact's Thread at once make one Thread", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const { conn } = yield* supportDesk
      const [a, b] = yield* Effect.all(
        [
          inbox.receive(conn.id, webhookIn("sami", "Hello?", "w-f1")),
          inbox.receive(conn.id, webhookIn("sami", "Anyone there?", "w-f2")),
        ],
        { concurrency: 2 },
      )
      expect(a.rootMessageId).toBe(b.rootMessageId)
    }),
  )
})
