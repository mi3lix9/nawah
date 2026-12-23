import { it } from "@effect/vitest"
import type { BotId, MessageId, TurnId } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { as, fakeConnector, until, waitFor } from "../../test/bots.ts"
import { connectionsApp } from "../../test/connections.ts"
import { call, desk } from "../../test/desk.ts"
import { freshDatabaseUrl, testAppOn } from "../../test/support.ts"
import { annBot, benBot, settleBot, turnRow, turnsOf } from "../../test/teams.ts"
import { schedulerRound } from "../automations/AutomationScheduler.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { Bot } from "../bots/Bot.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { REASONS } from "./requestMachine.ts"

// Requests between Bots for an outside person, end to end: `requestMachine.ts` is the rule, these are the flows.

const app = connectionsApp()

/** A visitor's Bot `a`, which may ask `b`, which may ask `c`. */
const named = Effect.gen(function* () {
  const w = yield* desk
  const c = yield* annBot(w, true)
  yield* w.sql`UPDATE bots SET instructions = ${`Ask @${w.b.handle} about orders`} WHERE id = ${w.a.id}`
  yield* w.sql`UPDATE bots SET instructions = ${`Ask @${c.handle} about stock`} WHERE id = ${w.b.id}`
  const bots = [w.a, w.b, c]
  /** No Bot starts anything more. */
  const quiet = Effect.gen(function* () {
    const n = w.fake.starts().length
    for (const _ of bots) for (const bot of bots) yield* settleBot(bot.id).pipe(Effect.ignoreCause)
    expect(w.fake.starts()).toHaveLength(n)
  })
  const list = (t3: string, rootMessageId: MessageId) =>
    call(w, t3, "threads_list", { rootMessageId, beforeSeq: null, limit: 50 })
  /** The visitor writes, and `a` asks `b`. */
  const asked = (key = "a") =>
    Effect.gen(function* () {
      const visit = yield* w.started(w.visit(key, `Question of ${key}`))
      const step = yield* w.started(w.finish(w.a.id, visit.turnId, `@${w.b.handle} look it up`))
      return { visit, step, root: yield* w.rootOf(visit.turnId) }
    })
  const botOf = (turnId: string) => Effect.map(turnRow(turnId), (r) => r!.botId)
  /** A turn of `bot` asks its owner, who hasn't answered when it ends. */
  const askOwner = (bot: BotId, turnId: TurnId) =>
    Effect.gen(function* () {
      const id = yield* (yield* Bot.client)(bot).Ask({ turnId, kind: "spend", summary: "Spend $5" })
      yield* w.sql`UPDATE approvals SET wake_on_decide = true WHERE id = ${id}`
      yield* w.finish(bot, turnId, "I asked my owner")
      return id
    })
  const decide = (
    bot: BotId,
    approvalId: Effect.Success<ReturnType<typeof askOwner>>,
    decision: "allow-once" | "deny",
  ) => Effect.flatMap(Bot.client, (client) => client(bot).Decide({ approvalId, decision, actor: w.owner.id }))
  const states = Effect.map(
    w.sql<{
      s: string
    }>`SELECT concat_ws(' ', q.state, q.reason) AS s FROM team_requests q JOIN team_runs r ON r.id = q.run_id
                         WHERE r.conversation_id = ${w.cid} ORDER BY q.id`,
    (rows) => rows.map((r) => r.s),
  )
  return { ...w, c, quiet, list, asked, botOf, askOwner, decide, states }
})
type Named = Effect.Success<typeof named>

it.layer(app.layer, { timeout: 120_000 })("a Bot's answer to another", (it) => {
  it.effect("the answer comes back to the Bot that asked, which answers the visitor, and there it ends", () =>
    Effect.gen(function* () {
      const w = yield* named
      const visit = yield* w.started(w.visit("a", "Where is my order?"))
      const root = yield* w.rootOf(visit.turnId)
      const step = yield* w.started(w.finish(w.a.id, visit.turnId, `@${w.b.handle} look it up`))
      const deeper = yield* w.started(w.finish(w.b.id, step.turnId, `@${w.c.handle} is it in stock?`))
      // Each answer goes to whoever asked for it, however deep, and not out.
      const up = yield* w.started(w.finish(w.c.id, deeper.turnId, "IN-STOCK"))
      expect((yield* turnRow(up.turnId))!.botId).toBe(w.b.id)
      expect(up.text).toContain("IN-STOCK")
      const back = yield* w.started(w.finish(w.b.id, up.turnId, "SHIPPED-TODAY"))
      expect(yield* turnRow(back.turnId)).toMatchObject({
        botId: w.a.id,
        askerId: (yield* turnRow(visit.turnId))!.askerId,
      })
      expect(back.t3ThreadId).toBe(visit.t3)
      expect(back.text).toContain("SHIPPED-TODAY")
      // Only what it handed on itself.
      expect(back.text).not.toContain("IN-STOCK")
      const read = yield* w.list(back.t3, root)
      expect(read.text).toContain("SHIPPED-TODAY")
      expect(read.text).not.toContain("IN-STOCK")
      yield* w.finish(w.a.id, back.turnId, "It ships today")
      expect((yield* w.replyOf(back.turnId)).via).toBe("web-chat")
      for (const turn of [step, deeper, up]) expect((yield* w.replyOf(turn.turnId)).via).toBeNull()
      yield* w.quiet

      // Later turns still know it; another visitor's never do.
      const later = yield* w.started(w.visit("a", "Thanks, and when?"))
      expect((yield* w.list(later.t3, root)).text).toContain("SHIPPED-TODAY")
      yield* w.finish(w.a.id, later.turnId, "Tomorrow")
      const other = yield* w.started(w.visit("b", "Hello"))
      expect(other.text).not.toMatch(/SHIPPED|STOCK/)
    }),
  )

  it.effect("Bots that ask each other end too, and a member's own request stays as it was", () =>
    Effect.gen(function* () {
      const w = yield* named
      yield* w.sql`UPDATE bots SET instructions = ${`Ask @${w.a.handle}`} WHERE id = ${w.b.id}`
      const visit = yield* w.started(w.visit("a", "Where is it?"))
      const step = yield* w.started(w.finish(w.a.id, visit.turnId, `@${w.b.handle} look it up`))
      const back = yield* w.started(w.finish(w.b.id, step.turnId, `@${w.a.handle} SHIPPED`))
      yield* w.finish(w.a.id, back.turnId, "It shipped")
      yield* w.quiet

      const mine = yield* w.started(w.say(w.owner, `@${w.a.handle} check stock`))
      const theirs = yield* w.started(w.finish(w.a.id, mine.turnId, `@${w.b.handle} check`))
      yield* w.finish(w.b.id, theirs.turnId, "Full")
      yield* w.quiet
    }),
  )

  it.effect("after an Approval, the Bots its automation names can still be asked", () =>
    Effect.gen(function* () {
      const w = yield* named
      yield* w.sql`UPDATE bots SET reply_in = 'mention' WHERE id = ${w.a.id}`
      yield* (yield* AutomationService).save(w.owner.id, w.a.id, null, {
        name: "Desk",
        enabled: true,
        when: { _tag: "connection", connectionId: w.conn.id },
        prompt: `Ask @${w.b.handle} about orders`,
        target: { _tag: "in-place" },
        activeHours: null,
        timeZone: "UTC",
        thread: "continue",
        skipIfNothingNew: false,
      })
      const first = yield* w.started(w.visit("a", "Refund me"))
      const client = (yield* Bot.client)(w.a.id)
      const approvalId = yield* client.Ask({ turnId: first.turnId, kind: "spend", summary: "Refund $5" })
      yield* w.sql`UPDATE approvals SET wake_on_decide = true WHERE id = ${approvalId}`
      yield* w.finish(w.a.id, first.turnId, "I asked")
      const next = yield* w.started(client.Decide({ approvalId, decision: "allow-once", actor: w.owner.id }))
      expect((yield* call(w, next.t3, "bots_roster", {})).text).toContain(w.b.handle)
      const step = yield* w.started(w.finish(w.a.id, next.turnId, `@${w.b.handle} refund it`))
      const back = yield* w.started(w.finish(w.b.id, step.turnId, "REFUNDED"))
      expect((yield* call(w, back.t3, "bots_roster", {})).text).toContain(w.b.handle)
    }),
  )

  it.effect("is its last word: not that it asked its owner, whatever the owner decides", () =>
    Effect.gen(function* () {
      for (const decision of ["allow-once", "deny"] as const) {
        const w = yield* named
        const { step } = yield* w.asked()
        const approval = yield* w.askOwner(w.b.id, step.turnId)
        yield* w.quiet
        const next = yield* w.started(w.decide(w.b.id, approval, decision))
        const back = yield* w.started(w.finish(w.b.id, next.turnId, `FINAL ${decision}`))
        expect(yield* w.botOf(back.turnId)).toBe(w.a.id)
        expect(back.text).toContain(`FINAL ${decision}`)
        expect(back.text).not.toContain("I asked my owner")
        yield* w.finish(w.a.id, back.turnId, "Here you go")
        yield* w.quiet
        expect(yield* w.states).toEqual(["answered"])
      }
    }),
  )

  const breaks = (w: Named, turnId: TurnId) =>
    Effect.gen(function* () {
      yield* (yield* Bot.client)(w.b.id).TurnEvent({ event: { _tag: "Failed", turnId, reason: "SECRET /home/ann" } })
    })
  const MIDWAY: Record<string, readonly [string, (w: Named, turnId: TurnId) => Effect.Effect<unknown, unknown, any>]> =
    {
      "it fails": [REASONS.failed, breaks],
      "it says nothing": [REASONS.failed, (w, turnId) => w.finish(w.b.id, turnId, "")],
      "it is stopped": [
        REASONS.stopped,
        (w, turnId) => Effect.flatMap(Bot.client, (client) => client(w.b.id).Stop({ turnId, actor: w.owner.id })),
      ],
      "its computer goes away": [
        REASONS.interrupted,
        (w) => Effect.flatMap(Bot.client, (client) => client(w.b.id).ConnectorDown({})),
      ],
      "it is deleted": [
        REASONS.unavailable,
        (w) => Effect.flatMap(as(w.owner.id), (rpc) => rpc["bots.delete"]({ botId: w.b.id })),
      ],
    }
  for (const [name, [reason, end]] of Object.entries(MIDWAY))
    it.effect(`or why there is none, in words for a visitor: ${name}`, () =>
      Effect.gen(function* () {
        const w = yield* named
        const { step } = yield* w.asked()
        const back = yield* w.started(end(w, step.turnId))
        expect(yield* w.botOf(back.turnId)).toBe(w.a.id)
        expect(back.text).toContain(`(couldn't answer: ${reason})`)
        expect(back.text).not.toContain("SECRET")
        yield* w.finish(w.a.id, back.turnId, "I can't look that up now")
        expect((yield* w.replyOf(back.turnId)).via).toBe("web-chat")
        yield* w.quiet
      }),
    )

  const BEFORE: Record<string, readonly [string, (w: Named) => Effect.Effect<unknown, unknown, any>]> = {
    "it is paused": [REASONS.unavailable, (w) => w.sql`UPDATE bots SET paused = true WHERE id = ${w.b.id}`],
    "the visitor may not use it": [
      REASONS.unavailable,
      (w) => w.sql`UPDATE bots SET use_access = 'owner' WHERE id = ${w.b.id}`,
    ],
    "it had enough turns this hour": [
      REASONS.busy,
      (w) => w.sql`UPDATE bots SET level_caps = jsonb_set(level_caps, '{user,turnsPerHour}', '0') WHERE id = ${w.b.id}`,
    ],
  }
  for (const [name, [reason, change]] of Object.entries(BEFORE))
    it.effect(`or why it took no turn: ${name}`, () =>
      Effect.gen(function* () {
        const w = yield* named
        yield* change(w)
        const visit = yield* w.started(w.visit("a", "Hello"))
        const back = yield* w.started(w.finish(w.a.id, visit.turnId, `@${w.b.handle} look it up`))
        expect(back.text).toContain(`(couldn't answer: ${reason})`)
        yield* w.finish(w.a.id, back.turnId, "Sorry")
        yield* w.quiet
      }),
    )

  it.effect("a computer that stays away has ten minutes; what waited there doesn't run after", () =>
    Effect.gen(function* () {
      const w = yield* named
      const theirs = yield* benBot(w)
      yield* w.sql`UPDATE bots SET ask_access = 'group' WHERE id = ${theirs.bot.id}`
      yield* w.sql`UPDATE bots SET instructions = ${`Ask @${theirs.bot.handle}`} WHERE id = ${w.a.id}`
      yield* theirs.fake.drop
      const visit = yield* w.started(w.visit("a", "Hello"))
      yield* w.finish(w.a.id, visit.turnId, `@${theirs.bot.handle} look`)
      yield* waitFor(turnsOf(theirs.bot.id), (t) => t.length === 1)
      yield* schedulerRound
      yield* w.quiet
      yield* w.sql`UPDATE team_requests SET asked_at = asked_at - 600001 WHERE bot_id = ${theirs.bot.id}`
      yield* w.sql`UPDATE bot_turns SET started_at = started_at - 600001 WHERE bot_id = ${theirs.bot.id}`
      const back = yield* w.started(schedulerRound)
      expect(back.text).toContain(`(couldn't answer: ${REASONS.offline})`)
      const again = yield* fakeConnector(theirs.fake.connectorId)
      yield* (yield* Bot.client)(theirs.bot.id).ConnectorUp({})
      expect((yield* turnsOf(theirs.bot.id)).map((t) => t.state)).toEqual(["stopped"])
      expect(again.starts()).toHaveLength(0)
      // Another person's Bot answers like the owner's own.
      yield* w.finish(w.a.id, back.turnId, "Later")
      const more = yield* w.started(w.visit("a", "And now?"))
      const step = yield* w.started(w.finish(w.a.id, more.turnId, `@${theirs.bot.handle} look`), again)
      const answer = yield* w.started(w.finish(theirs.bot.id, step.turnId, "FROM-BEN"))
      expect(answer.text).toContain("FROM-BEN")
    }),
  )

  it.effect("the step limit is told once, and asking again and again ends", () =>
    Effect.gen(function* () {
      const w = yield* named
      let at: { turnId: TurnId; text: string } = yield* w.started(w.visit("a", "Hello"))
      let rounds = 0
      for (;;) {
        const step = yield* w.started(w.finish(w.a.id, at.turnId, `@${w.b.handle} once more`))
        // Not B's turn but A's own again: told that the steps are used up.
        if ((yield* w.botOf(step.turnId)) === w.a.id) {
          at = step
          break
        }
        rounds++
        at = yield* w.started(w.finish(w.b.id, step.turnId, "Again"))
      }
      expect(rounds).toBeGreaterThan(1)
      expect(at.text).toContain(`(couldn't answer: ${REASONS.limit})`)
      yield* w.finish(w.a.id, at.turnId, `@${w.b.handle} once more`)
      yield* w.quiet
      const [run] = yield* w.sql<{ state: string }>`SELECT state FROM team_runs WHERE conversation_id = ${w.cid}`
      expect(run!.state).toBe("done")
    }),
  )

  it.effect("an internal note changes nothing; a member's message to the visitor drops it", () =>
    Effect.gen(function* () {
      const w = yield* named
      const one = yield* w.asked("a")
      // A reply there would wake A as well: only what it does to the request counts here.
      const replyIn = (value: string) => w.sql`UPDATE bots SET reply_in = ${value} WHERE id = ${w.a.id}`
      yield* replyIn("mention")
      yield* w.say(w.ben, "he called before", one.root, true)
      const back = yield* w.started(w.finish(w.b.id, one.step.turnId, "FOUND"))
      expect(back.text).toContain("FOUND")
      yield* w.finish(w.a.id, back.turnId, "Found it")

      yield* replyIn("mention-or-reply")
      const two = yield* w.asked("b")
      yield* replyIn("mention")
      yield* w.say(w.ben, "I'll take this one", two.root)
      yield* w.finish(w.b.id, two.step.turnId, "TOO-LATE")
      yield* w.quiet
      expect(yield* w.states).toEqual(["answered", "dropped"])
      expect((yield* w.replyOf(two.step.turnId)).via).toBeNull()
    }),
  )

  it.effect("being told doesn't use up the visitor's turns, and gives them none", () =>
    Effect.gen(function* () {
      const w = yield* named
      yield* w.sql`UPDATE bots SET level_caps = jsonb_set(level_caps, '{user,turnsPerHour}', '2') WHERE id = ${w.a.id}`
      for (const _ of [1, 2]) {
        const { step } = yield* w.asked()
        const back = yield* w.started(w.finish(w.b.id, step.turnId, "FOUND"))
        yield* w.finish(w.a.id, back.turnId, "Found it")
      }
      yield* w.visit("a", "One more")
      yield* w.quiet
    }),
  )

  it.effect("never goes out, also when a member gives the Thread to the Bot that works on it; the asker's does", () =>
    Effect.gen(function* () {
      const w = yield* named
      const { step, root } = yield* w.asked()
      yield* w.setOwner(root, w.b.id)
      const back = yield* w.started(w.finish(w.b.id, step.turnId, "INTERNAL-FACTS"))
      expect((yield* w.replyOf(step.turnId)).via).toBeNull()
      yield* w.finish(w.a.id, back.turnId, "All good")
      expect((yield* w.replyOf(back.turnId)).via).toBe("web-chat")
      yield* w.quiet
    }),
  )

  it.effect("one request for a Bot and turn, however it is asked", () =>
    Effect.gen(function* () {
      const w = yield* named
      const visit = yield* w.started(w.visit("a", "Hello"))
      const ask = (task: string) => call(w, visit.t3, "bots_ask", { handle: w.b.handle, task })
      const step = yield* w.started(Effect.map(ask("look it up"), (r) => expect(r.isError).toBe(false)))
      expect(yield* ask("look harder")).toMatchObject({ isError: true, text: expect.stringContaining("already asked") })
      yield* w.finish(w.a.id, visit.turnId, `One moment, I asked @${w.b.handle}`)
      yield* w.quiet
      const back = yield* w.started(w.finish(w.b.id, step.turnId, "FOUND"))
      yield* w.finish(w.a.id, back.turnId, "Found it")
      yield* w.quiet
      expect(yield* turnsOf(w.b.id)).toHaveLength(1)
    }),
  )

  it.effect("two visitors at once each get their own", () =>
    Effect.gen(function* () {
      const w = yield* named
      const one = yield* w.asked("a")
      const other = yield* w.started(w.visit("b", "Question of b"))
      // B is busy with the first; the second waits.
      yield* w.finish(w.a.id, other.turnId, `@${w.b.handle} look it up`)
      yield* waitFor(turnsOf(w.b.id), (t) => t.length === 2)
      const n = w.fake.starts().length
      yield* w.finish(w.b.id, one.step.turnId, "FOR-A")
      yield* until(
        () => w.fake.starts().length,
        (k) => k === n + 2,
      )
      const next = w.fake.starts().slice(n)
      const told = next.find((s) => s.text.includes("FOR-A"))!
      const second = next.find((s) => s !== told)!
      expect(yield* w.rootOf(told.turnId)).toBe(one.root)
      yield* w.finish(w.a.id, told.turnId, "a")
      const back = yield* w.started(w.finish(w.b.id, second.turnId, "FOR-B"))
      expect(back.text).not.toMatch(/FOR-A|Question of a/)
      expect(yield* w.rootOf(back.turnId)).toBe(yield* w.rootOf(other.turnId))
    }),
  )

  it.effect("an outcome that got lost on its way is told by the scheduler, once", () =>
    Effect.gen(function* () {
      const w = yield* named
      const { step } = yield* w.asked()
      const back = yield* w.started(w.finish(w.b.id, step.turnId, "FOUND"))
      yield* w.finish(w.a.id, back.turnId, "Found it")
      // As if the server went down between the answer and the turn that hears it.
      yield* w.sql`UPDATE bot_turns SET answers = NULL WHERE id = ${back.turnId}`
      yield* w.sql`UPDATE team_requests SET told_at = NULL, closed_at = closed_at - 60001
                   WHERE run_id IN (SELECT id FROM team_runs WHERE conversation_id = ${w.cid})`
      const again = yield* w.started(schedulerRound)
      expect(again.text).toContain("FOUND")
      yield* w.finish(w.a.id, again.turnId, "Found it")
      yield* schedulerRound
      yield* w.quiet
    }),
  )

  it.effect("nobody is told when the Bot that asked is gone", () =>
    Effect.gen(function* () {
      const w = yield* named
      const { step } = yield* w.asked()
      yield* (yield* as(w.owner.id))["bots.delete"]({ botId: w.a.id })
      yield* w.finish(w.b.id, step.turnId, "FOUND")
      yield* w.quiet
      expect(yield* w.states).toEqual(["dropped"])
    }),
  )
})

const restarted = <A>(
  before: (w: Named) => Effect.Effect<A, unknown, any>,
  after: (w: Named, a: A) => Effect.Effect<unknown, unknown, any>,
) =>
  Effect.gen(function* () {
    const app = testAppOn(yield* freshDatabaseUrl, PhotoStore.layerMemory)
    const { w, a } = yield* Effect.gen(function* () {
      const w = yield* named
      return { w, a: yield* before(w) }
    }).pipe(Effect.scoped, Effect.provide(app, { local: true }))
    yield* Effect.gen(function* () {
      const fake = yield* fakeConnector(w.connectorId)
      yield* after({ ...w, fake }, a)
    }).pipe(Effect.scoped, Effect.provide(app, { local: true }))
  }) as Effect.Effect<void>

/** The `n`th turn sent to the computer. */
const startAt = (w: Named, n: number) =>
  Effect.map(
    until(
      () => w.fake.starts(),
      (all) => all.length >= n,
    ),
    (all) => all[n - 1]!,
  )
const wakeUp = (...bots: ReadonlyArray<BotId>) =>
  Effect.flatMap(Bot.client, (client) => Effect.forEach(bots, (b) => client(b).ConnectorUp({}), { discard: true }))

it.live(
  "a Bot told its answer while it worked for someone else hears it after a restart",
  () =>
    restarted(
      (w) =>
        Effect.gen(function* () {
          const { step } = yield* w.asked("a")
          yield* w.started(w.visit("b", "Hello"))
          yield* w.finish(w.b.id, step.turnId, "FOUND")
          yield* waitFor(turnsOf(w.a.id), (t) => t.at(-1)?.state === "queued" && t.length === 3)
        }),
      (w) =>
        Effect.gen(function* () {
          yield* wakeUp(w.a.id, w.b.id)
          expect((yield* startAt(w, 1)).text).toContain("FOUND")
        }),
    ),
  120_000,
)

it.live(
  "a request waits for its owner's Approval through a restart, and one that was running then is told",
  () =>
    restarted(
      (w) =>
        Effect.gen(function* () {
          const { step } = yield* w.asked("a")
          const approval = yield* w.askOwner(w.b.id, step.turnId)
          const other = yield* w.asked("b")
          return { approval, running: other.step.turnId }
        }),
      (w, { approval }) =>
        Effect.gen(function* () {
          yield* wakeUp(w.a.id, w.b.id)
          expect((yield* startAt(w, 1)).text).toContain(`(couldn't answer: ${REASONS.interrupted})`)
          yield* w.decide(w.b.id, approval, "allow-once")
          const next = yield* startAt(w, 2)
          yield* (yield* Bot.client)(w.b.id).TurnEvent({
            event: { _tag: "Completed", turnId: next.turnId, text: "FINAL" },
          })
          yield* (yield* Bot.client)(w.a.id).TurnEvent({
            event: { _tag: "Completed", turnId: w.fake.starts()[0]!.turnId, text: "Sorry" },
          })
          expect((yield* startAt(w, 3)).text).toContain("FINAL")
        }),
    ),
  120_000,
)
