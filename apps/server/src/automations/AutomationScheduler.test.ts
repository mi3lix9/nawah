import { it } from "@effect/vitest"
import {
  DEFAULT_GATES,
  type AutomationDraft,
  type AutomationId,
  type AutomationRunId,
  type BotId,
  type ConversationId,
  type TurnEvent,
  type TurnId,
} from "@nawah/contracts"
import { Clock, Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { botWorld, until, waitFor } from "../../test/bots.ts"
import { flush, person, send, TestApp } from "../../test/support.ts"
import { ApprovalService } from "../bots/ApprovalService.ts"
import { Bot } from "../bots/Bot.ts"
import { GroupService } from "../groups/GroupService.ts"
import { schedulerRound } from "./AutomationScheduler.ts"
import { AutomationService } from "./AutomationService.ts"

const HOUR = 3_600_000

const done =
  (t: string) =>
  (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text: t })

const draft = (over: Partial<AutomationDraft> = {}): AutomationDraft => ({
  name: "Morning brief",
  enabled: true,
  when: { _tag: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: "09:00" },
  prompt: "Tell me what's on today",
  target: { _tag: "bot-chat" },
  activeHours: null,
  timeZone: "UTC",
  thread: "fresh",
  skipIfNothingNew: false,
  ...over,
})

/** The automation's runs, newest first. */
const runsOf = (id: AutomationId) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{ id: string; outcome: string; reason: string; messageId: string | null; turnId: string | null }>`
      SELECT id, outcome, reason, message_id, turn_id FROM automation_runs WHERE automation_id = ${id}
      ORDER BY started_at DESC, id DESC`.pipe(Effect.orDie),
  )

const settle = (botId: BotId) =>
  Effect.flatMap(Bot.client, (client) =>
    client(botId).TurnEvent({ event: { _tag: "Text", turnId: "t_none" as TurnId, text: "" } }),
  ).pipe(Effect.orDie, Effect.andThen(flush))

/** Messages of a conversation, oldest first, with the automation chip. */
const messagesIn = (conversationId: ConversationId) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{
      id: string
      kind: string
      body: string
      ref: string | null
      threadRootId: string | null
      automation: { id: string; name: string; kind: string } | null
    }>`SELECT id, kind, body, ref, thread_root_id, automation FROM messages WHERE conversation_id = ${conversationId} ORDER BY seq`.pipe(
      Effect.orDie,
    ),
  )

it.layer(TestApp, { timeout: 120_000 })("AutomationScheduler and Bot.Wake", (it) => {
  it.effect("a due weekly run wakes the Bot: its prompt, an anchor, a reply with the chip, outcome posted", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const { owner, bot, chat, fake } = yield* botWorld()
      const t0 = yield* Clock.currentTimeMillis
      const a = yield* automations.save(owner.id, bot.id, null, draft())
      // The next 09:00 UTC.
      const due = Math.floor((t0 - 9 * HOUR) / (24 * HOUR)) * 24 * HOUR + 33 * HOUR
      expect(a.nextAt).toBe(due)
      yield* TestClock.adjust(due - t0)
      yield* schedulerRound
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      const start = fake.starts()[0]!
      expect(start.text).toMatch(/^Woken by: Morning brief \(Every day 09:00\)\n\nTell me what's on today/)
      expect(start.t3ThreadId).toBeNull()
      expect(start.runtimeMode).toBe("auto")
      yield* fake.emit(bot.id, done("Good morning, Ann"))
      const [run] = yield* waitFor(runsOf(a.id), (r) => r[0]?.outcome === "posted")
      const msgs = yield* messagesIn(chat.id)
      const anchor = msgs.find((m) => m.ref === "automation-run")!
      expect(anchor).toMatchObject({ kind: "system", body: "Morning brief · Every day 09:00", threadRootId: null })
      const reply = msgs.find((m) => m.kind === "bot-reply")!
      expect(reply).toMatchObject({
        body: "Good morning, Ann",
        threadRootId: anchor.id,
        automation: { id: a.id, name: "Morning brief", kind: "weekly" },
      })
      expect(run!.messageId).toBe(reply.id)
      // The next one is tomorrow; the scheduler won't fire it again today.
      expect((yield* automations.load(a.id))!.nextAt).toBe(due + 24 * HOUR)
      yield* schedulerRound
      yield* settle(bot.id)
      expect(fake.starts()).toHaveLength(1)
    }),
  )

  it.effect("a silent check-in posts nothing, keeps its scratch for the next run, and starts a fresh T3 thread", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const { owner, bot, chat, fake } = yield* botWorld()
      yield* automations.updateBot(owner.id, bot.id, { initiative: "full" })
      const a = yield* automations.save(
        owner.id,
        bot.id,
        null,
        draft({ name: "Inbox watch", when: { _tag: "check-in", minutes: 30 }, prompt: "Anything new?" }),
      )
      yield* TestClock.adjust("30 minutes")
      yield* schedulerRound
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      const [first] = yield* runsOf(a.id)
      yield* automations.wakeDone(bot.id, first!.id as AutomationRunId, { notify: false, scratch: "seen #41" })
      yield* fake.emit(bot.id, done("Nothing new."))
      yield* waitFor(runsOf(a.id), (r) => r[0]?.outcome === "silent")
      const msgs = yield* messagesIn(chat.id)
      expect(msgs.filter((m) => m.kind === "bot-reply" || m.ref === "automation-run")).toEqual([])

      yield* TestClock.adjust("30 minutes")
      yield* schedulerRound
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(fake.starts()[1]!.text).toContain("Your scratch for this automation:\nseen #41")
      expect(fake.starts()[1]!.t3ThreadId).toBeNull()
    }),
  )

  it.effect("ticks missed while down fold into one run, marked missed", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const { owner, bot, fake } = yield* botWorld()
      const sql = yield* SqlClient.SqlClient
      const a = yield* automations.save(owner.id, bot.id, null, draft())
      // Down for three days: the 09:00 ticks of the three days before now were never run. The clock stays put, so
      // the scheduler's own singleton doesn't take a round in between.
      // Tests share the clock: count from the last 09:00 UTC at or before now.
      const t = yield* Clock.currentTimeMillis
      const lastTick = Math.floor((t - 9 * HOUR) / (24 * HOUR)) * 24 * HOUR + 9 * HOUR
      yield* sql`UPDATE automations SET next_at = ${lastTick - 72 * HOUR} WHERE id = ${a.id}`
      yield* schedulerRound
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, done("Catching up"))
      const runs = yield* waitFor(runsOf(a.id), (r) => r[0]?.outcome === "missed")
      expect(runs).toHaveLength(1)
      expect(runs[0]!.reason).toBe("Every day 09:00 (4 missed)")
      expect((yield* automations.load(a.id))!.nextAt).toBe(lastTick + 24 * HOUR)
    }),
  )

  it.effect("skipped without a turn: a paused Bot, initiative off, and a check-in with initiative schedules", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const sql = yield* SqlClient.SqlClient
      const { owner, bot, fake } = yield* botWorld()
      const a = yield* automations.save(owner.id, bot.id, null, draft())
      const fire = (expected: string) =>
        Effect.gen(function* () {
          yield* automations.runNow(owner.id, a.id, null)
          yield* sql`UPDATE automation_runs SET reason = 'Scheduled' WHERE automation_id = ${a.id} AND reason = 'Run now'`
          yield* schedulerRound
          const runs = yield* waitFor(runsOf(a.id), (r) => r[0]?.outcome === "skipped")
          expect(runs[0]!.turnId).toBeNull()
          const [row] = yield* sql<{ summary: string }>`SELECT summary FROM automation_runs WHERE id = ${runs[0]!.id}`
          expect(row!.summary).toBe(expected)
          yield* sql`DELETE FROM automation_runs WHERE automation_id = ${a.id}`
        })
      yield* sql`UPDATE bots SET paused = true WHERE id = ${bot.id}`
      yield* fire("The Bot is paused")
      yield* sql`UPDATE bots SET paused = false WHERE id = ${bot.id}`
      yield* automations.updateBot(owner.id, bot.id, { initiative: "off" })
      yield* fire("The Bot's initiative doesn't allow this automation")
      yield* automations.updateBot(owner.id, bot.id, { initiative: "schedules" })
      yield* automations.save(owner.id, bot.id, a.id, draft({ when: { _tag: "check-in", minutes: 30 } }))
      yield* fire("The Bot's initiative doesn't allow this automation")
      expect(fake.starts()).toHaveLength(0)
    }),
  )

  it.effect("proactivePost always: the post into a Group room waits for the owner's Approval, then goes", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const approvals = yield* ApprovalService
      const groups = yield* GroupService
      const { owner, bot, chat, fake } = yield* botWorld()
      const { group, room } = yield* groups.create(owner.id, "Team", "general", [])
      yield* groups.addBot(owner.id, group.id, bot.id)
      yield* automations.updateBot(owner.id, bot.id, { gates: { ...DEFAULT_GATES, proactivePost: "always" } })
      const a = yield* automations.save(
        owner.id,
        bot.id,
        null,
        draft({ name: "Standup", target: { _tag: "conversation", conversationId: room.conversationId } }),
      )
      yield* automations.runNow(owner.id, a.id, null)
      yield* schedulerRound
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, done("Standup time! What did you do yesterday?"))
      yield* waitFor(runsOf(a.id), (r) => r[0]?.outcome === "posted")
      // Nothing in the room yet: the draft and the card are in the Bot chat.
      expect((yield* messagesIn(room.conversationId)).filter((m) => m.kind === "bot-reply")).toEqual([])
      expect((yield* messagesIn(chat.id)).filter((m) => m.kind === "bot-reply")).toHaveLength(1)
      const [pending] = yield* approvals.pending(owner.id)
      expect(pending).toMatchObject({ tool: "post", summary: "Post in #general", state: "pending" })
      yield* (yield* Bot.client)(bot.id).Decide({ approvalId: pending!.id, decision: "allow-once", actor: owner.id })
      const inRoom = yield* waitFor(messagesIn(room.conversationId), (m) => m.some((x) => x.kind === "bot-reply"))
      const anchor = inRoom.find((m) => m.ref === "automation-run")!
      expect(inRoom.find((m) => m.kind === "bot-reply")).toMatchObject({
        body: "Standup time! What did you do yesterday?",
        threadRootId: anchor.id,
        automation: { id: a.id, name: "Standup" },
      })
    }),
  )

  it.effect("a new message in a watched room wakes the Bot in place, with the message as payload", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const groups = yield* GroupService
      const { owner, bot, fake } = yield* botWorld()
      const { group, room } = yield* groups.create(owner.id, "Team", "support", [])
      yield* groups.addBot(owner.id, group.id, bot.id)
      const omar = yield* person("omar")
      const invite = yield* groups.createInvite(owner.id, group.id, 3_600_000, null)
      yield* groups.join(omar.id, invite.code)
      const a = yield* automations.save(
        owner.id,
        bot.id,
        null,
        draft({
          name: "Triage",
          when: { _tag: "event", event: "new-message", groupId: group.id, roomId: room.id },
          target: { _tag: "in-place" },
          prompt: "Label the question",
        }),
      )
      const q = yield* send(omar.id, room.conversationId, "How do I reset my password?")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(fake.starts()[0]!.text).toContain("Woken by: Triage (New message)")
      expect(fake.starts()[0]!.text).toContain("Payload:\nHow do I reset my password?")
      yield* fake.emit(bot.id, done("Label: account"))
      yield* waitFor(runsOf(a.id), (r) => r[0]?.outcome === "posted")
      const msgs = yield* messagesIn(room.conversationId)
      expect(msgs.find((m) => m.kind === "bot-reply")).toMatchObject({ body: "Label: account", threadRootId: q.id })
    }),
  )

  it.effect(
    "approvals_request from a running wake turn: an Approval for the owner; a late decision wakes the Bot",
    () =>
      Effect.gen(function* () {
        const automations = yield* AutomationService
        const approvals = yield* ApprovalService
        const sql = yield* SqlClient.SqlClient
        const { owner, bot, fake } = yield* botWorld()
        const a = yield* automations.save(owner.id, bot.id, null, draft())
        yield* automations.runNow(owner.id, a.id, null)
        yield* schedulerRound
        yield* until(
          () => fake.starts().length,
          (n) => n === 1,
        )
        const client = (yield* Bot.client)(bot.id)
        const turnId = fake.starts()[0]!.turnId
        const approvalId = yield* client.Ask({ turnId, kind: "promise", summary: "Promise delivery by Friday" })
        const [pending] = yield* approvals.pending(owner.id)
        expect(pending).toMatchObject({ id: approvalId, tool: "promise", summary: "Promise delivery by Friday" })
        // The tool gave up waiting and the turn ended; the decision comes later.
        yield* sql`UPDATE approvals SET wake_on_decide = true WHERE id = ${approvalId}`
        yield* fake.emit(bot.id, done("I asked my owner."))
        yield* waitFor(runsOf(a.id), (r) => r[0]?.outcome === "posted")
        yield* client.Decide({ approvalId, decision: "deny", actor: owner.id })
        yield* until(
          () => fake.starts().length,
          (n) => n === 2,
        )
        expect(fake.starts()[1]!.text).toMatch(/^Woken by: Approval \(Denied: Promise delivery by Friday\)/)
        // Someone else's turn can't ask.
        const other = yield* client.Ask({ turnId: "t_other" as TurnId, kind: "spend", summary: "x" }).pipe(Effect.flip)
        expect(other._tag).toBe("Conflict")
      }),
  )
})
