import { it } from "@effect/vitest"
import {
  CAPABILITY_RESUME,
  known,
  type ApprovalId,
  type BotId,
  type ConnectorCommand,
  type TurnEvent,
  type TurnId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { as, botWorld, everything, fakeConnector, setCapabilities, until, waitFor } from "../../test/bots.ts"
import { flush, freshDatabaseUrl, send, TestApp, testAppOn } from "../../test/support.ts"
import { done, teamWorld, turnRow } from "../../test/teams.ts"
import { schedulerRound } from "../automations/AutomationScheduler.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { syncBot } from "../connectors/online.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { ApprovalService } from "./ApprovalService.ts"
import { Bot } from "./Bot.ts"

// A server or connector restart while an Approval waits, or while a turn runs (specs/v0/SPEC.md §8.2, §8.3).

type World = Effect.Success<ReturnType<typeof botWorld>>
type Fake = World["fake"]

const asks =
  (requestId: string, text = `rm ${requestId}`) =>
  (turnId: TurnId): TurnEvent => ({
    _tag: "ApprovalRequested",
    turnId,
    requestId: requestId as never,
    tool: "command",
    summary: text,
    detail: null,
    text,
  })

const states = (botId: BotId) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{ s: string }>`SELECT state AS s FROM bot_turns WHERE bot_id = ${botId} ORDER BY id`.pipe(
      Effect.map((r) => r.map((x) => x.s).join()),
    ),
  )
/** The turn's requests with their state, oldest first: "r1 pending". */
const cards = (turnId: string) =>
  Effect.flatMap(
    Effect.service(SqlClient.SqlClient),
    (sql) =>
      sql<{ id: ApprovalId; c: string }>`
      SELECT id, t3_request_id || ' ' || state AS c FROM approvals WHERE turn_id = ${turnId} ORDER BY created_at, id`,
  )
const event = (botId: BotId, turnId: TurnId, make: (turnId: TurnId) => TurnEvent) =>
  Effect.flatMap(Bot.client, (client) => client(botId).TurnEvent({ event: make(turnId) }))
const decide = (w: World, approvalId: ApprovalId, decision: "allow-once" | "always-allow" = "allow-once") =>
  Effect.flatMap(Bot.client, (client) => client(w.bot.id).Decide({ approvalId, decision, actor: w.owner.id }))
const tags = (fake: Fake) => fake.commands.map((c) => c._tag).filter((t) => t !== "ListModels")
const first = <T extends ConnectorCommand["_tag"]>(fake: Fake, tag: T) =>
  fake.commands.find((c): c is Extract<ConnectorCommand, { _tag: T }> => c._tag === tag)

/** The owner's message starts a turn, on a connector that can resume turns or an older one. */
const running = (holds: ReadonlyArray<string> | undefined) =>
  Effect.gen(function* () {
    const w = yield* botWorld()
    w.fake.config.holds = holds
    if (holds !== undefined) yield* setCapabilities(w.connectorId, [CAPABILITY_RESUME])
    yield* send(w.owner.id, w.chat.id, "clean up")
    yield* until(
      () => w.fake.starts().length,
      (n) => n === 1,
    )
    const turnId = w.fake.starts()[0]!.turnId
    const sql = yield* SqlClient.SqlClient
    yield* waitFor(
      sql<{ t3: string | null }>`SELECT t3_thread_id AS t3 FROM bot_turns WHERE id = ${turnId}`,
      (r) => r[0]?.t3 != null,
    )
    return { ...w, turnId }
  })
const waiting = (holds: ReadonlyArray<string> | undefined) =>
  Effect.gen(function* () {
    const w = yield* running(holds)
    yield* w.fake.emit(w.bot.id, asks("r1"))
    yield* waitFor(cards(w.turnId), (c) => c.length === 1)
    return w
  })
type Waiting = Effect.Success<ReturnType<typeof waiting>>

/** The Bot works again: it answers a new message. */
const answersNext = (w: Waiting, fake: Fake) =>
  Effect.gen(function* () {
    const before = fake.starts().length
    yield* send(w.owner.id, w.chat.id, "and now?")
    yield* until(
      () => fake.starts().length,
      (n) => n === before + 1,
    )
  })

it.layer(TestApp, { timeout: 120_000 })("the connector restarts", (it) => {
  it.effect("the Approval waits, can't be answered while the computer is away, and works once it is back", () =>
    Effect.gen(function* () {
      const w = yield* waiting(["r1"])
      yield* w.fake.drop
      const [card] = yield* cards(w.turnId)
      expect(yield* states(w.bot.id)).toBe("awaiting-approval")
      const away = yield* Effect.flip(decide(w, card!.id))
      expect(away).toMatchObject({ _tag: "Invalid", ...known("computer-offline") })
      yield* send(w.owner.id, w.chat.id, "one more thing")

      const back = yield* fakeConnector(w.connectorId, ["r1"])
      const resume = yield* until(
        () => first(back, "ResumeTurn"),
        (c) => c !== undefined,
      )
      expect(resume).toMatchObject({ turnId: w.turnId, t3ThreadId: "t3-thread-1", t3MessageId: `msg-${w.turnId}` })
      yield* event(w.bot.id, w.turnId, asks("r1"))
      expect((yield* cards(w.turnId)).map((c) => c.c)).toEqual(["r1 pending"])
      yield* decide(w, card!.id)
      expect(first(back, "Respond")).toMatchObject({ t3ThreadId: "t3-thread-1", requestId: "r1", decision: "accept" })
      // The next message starts only once this turn is over.
      expect(back.starts()).toHaveLength(0)
      yield* event(w.bot.id, w.turnId, done("Cleaned"))
      yield* until(
        () => back.starts().length,
        (n) => n === 1,
      )
      expect(yield* everything(w.owner, w.chat.id)).toContainEqual(expect.objectContaining({ body: "Cleaned" }))
      expect(tags(back)).not.toContain("Stop")
    }),
  )

  it.effect(
    "answered or ended in T3 meanwhile: the old card closes and approves nothing, a new request gets its own",
    () =>
      Effect.gen(function* () {
        const w = yield* waiting([])
        yield* w.fake.drop
        const back = yield* fakeConnector(w.connectorId, ["r2"])
        yield* until(
          () => first(back, "ResumeTurn"),
          (c) => c !== undefined,
        )
        yield* event(w.bot.id, w.turnId, asks("r2", "rm -rf /"))
        const [old, fresh] = yield* waitFor(
          cards(w.turnId),
          (c) => c.map((x) => x.c).join() === "r1 expired,r2 pending",
        )
        expect(yield* Effect.flip(decide(w, old!.id))).toMatchObject({ _tag: "Conflict" })
        expect(tags(back)).not.toContain("Respond")
        expect(yield* states(w.bot.id)).toBe("awaiting-approval")
        yield* decide(w, fresh!.id)
        expect(first(back, "Respond")).toMatchObject({ requestId: "r2" })
        yield* event(w.bot.id, w.turnId, done("ok"))
        yield* waitFor(states(w.bot.id), (s) => s === "completed")
      }),
  )

  it.effect("back much later, and T3 lost the turn: it ends, and the Bot answers again", () =>
    Effect.gen(function* () {
      const w = yield* waiting(["r1"])
      yield* w.fake.drop
      const back = yield* fakeConnector(w.connectorId, null)
      yield* waitFor(states(w.bot.id), (s) => s === "interrupted")
      yield* waitFor(cards(w.turnId), (c) => c.map((x) => x.c).join() === "r1 expired")
      yield* answersNext(w, back)
      expect(tags(back)).toEqual(["ResumeTurn", "Stop", "StartTurn"])
    }),
  )

  for (const [what, holds] of [
    ["an older connector", undefined],
    ["a connector that was replaced by an older one", ["r1"]],
  ] as const)
    it.effect(`${what} can't resume: T3's old run is stopped before the next turn starts`, () =>
      Effect.gen(function* () {
        const w = yield* waiting(holds)
        yield* w.fake.drop
        yield* send(w.owner.id, w.chat.id, "and now?")
        const back = yield* fakeConnector(w.connectorId)
        yield* waitFor(states(w.bot.id), (s) => s.startsWith("interrupted"))
        yield* until(
          () => back.starts().length,
          (n) => n === 1,
        )
        expect(tags(back)).toEqual(["Stop", "StartTurn"])
        expect(first(back, "Stop")).toMatchObject({ turnId: w.turnId, t3ThreadId: "t3-thread-1" })
        yield* waitFor(cards(w.turnId), (c) => c.map((x) => x.c).join() === "r1 expired")
      }),
    )

  it.effect("a turn that was working is stopped in T3 too, and nothing starts until T3 said so", () =>
    Effect.gen(function* () {
      const w = yield* running(["r1"])
      yield* w.fake.drop
      expect(yield* states(w.bot.id)).toBe("interrupted")
      const back = yield* fakeConnector(w.connectorId, [])
      // This connector answers its Stop only when told to.
      back.config.answerStop = false
      yield* until(
        () => tags(back),
        (t) => t.includes("Stop"),
      )
      yield* back.drop
      const again = yield* fakeConnector(w.connectorId, [])
      again.config.answerStop = false
      yield* send(w.owner.id, w.chat.id, "and now?")
      yield* until(
        () => tags(again),
        (t) => t.includes("Stop"),
      )
      expect(yield* states(w.bot.id)).toBe("interrupted,queued")
      yield* again.registry.complete(again.session, {
        commandId: first(again, "Stop")!.commandId,
        ok: true,
        error: null,
      })
      yield* until(
        () => again.starts().length,
        (n) => n === 1,
      )
    }),
  )

  it.effect("Stop pressed while the computer is away reaches T3 when it is back", () =>
    Effect.gen(function* () {
      const w = yield* waiting(["r1"])
      yield* w.fake.drop
      yield* (yield* Bot.client)(w.bot.id).Stop({ turnId: w.turnId, actor: w.owner.id })
      expect(yield* states(w.bot.id)).toBe("stopped")
      const back = yield* fakeConnector(w.connectorId, ["r1"])
      yield* answersNext(w, back)
      expect(tags(back)).toEqual(["Stop", "StartTurn"])
      // Said once: the next reconnect has nothing left to stop.
      yield* event(w.bot.id, back.starts()[0]!.turnId, done("ok"))
      yield* back.drop
      const later = yield* fakeConnector(w.connectorId, [])
      yield* answersNext(w, later)
      expect(tags(later)).toEqual(["StartTurn"])
    }),
  )

  it.effect("the computer dials in again before its old socket was seen to close: nothing hangs", () =>
    Effect.gen(function* () {
      const works = yield* running(["r1"])
      // Nobody is at the old socket any more.
      works.fake.config.answerStop = false
      const back = yield* fakeConnector(works.connectorId, [])
      yield* answersNext(works, back)
      expect(yield* states(works.bot.id)).toBe("interrupted,starting")
      expect(tags(back)).toEqual(["Stop", "StartTurn"])

      const waits = yield* waiting(["r1"])
      const again = yield* fakeConnector(waits.connectorId, ["r1"])
      yield* until(
        () => tags(again),
        (t) => t.includes("ResumeTurn"),
      )
      expect(yield* states(waits.bot.id)).toBe("awaiting-approval")
      // Another Bot on the computer changes nothing for this one.
      yield* syncBot(waits.connectorId)
      yield* flush
      expect(tags(again)).toEqual(["ResumeTurn"])
    }),
  )

  it.effect("a computer its owner removed never comes back: the turn ends at once", () =>
    Effect.gen(function* () {
      const w = yield* waiting(["r1"])
      yield* (yield* as(w.owner.id))["connectors.revoke"]({ connectorId: w.connectorId })
      yield* waitFor(states(w.bot.id), (s) => s === "interrupted")
      yield* waitFor(cards(w.turnId), (c) => c.map((x) => x.c).join() === "r1 expired")
    }),
  )
})

/** Two servers, one after the other, on one database. */
const restarted = <A>(before: Effect.Effect<A, unknown, any>, after: (a: A) => Effect.Effect<unknown, unknown, any>) =>
  Effect.gen(function* () {
    const app = testAppOn(yield* freshDatabaseUrl, PhotoStore.layerMemory)
    const a = yield* before.pipe(Effect.scoped, Effect.provide(app, { local: true }))
    yield* after(a).pipe(Effect.scoped, Effect.provide(app, { local: true }))
  }) as Effect.Effect<void>

it.live(
  "the server restarts: the Approval is still there, and can also be always allowed",
  () =>
    restarted(waiting(["r1"]), (w) =>
      Effect.gen(function* () {
        const back = yield* fakeConnector(w.connectorId, ["r1"])
        yield* until(
          () => first(back, "ResumeTurn"),
          (c) => c !== undefined,
        )
        // The connector asks again what is open: the whole text was only in the first server's memory.
        yield* event(w.bot.id, w.turnId, asks("r1"))
        const [card] = yield* cards(w.turnId)
        expect(card!.c).toBe("r1 pending")
        yield* decide(w, card!.id, "always-allow")
        expect(first(back, "Respond")).toMatchObject({ requestId: "r1", decision: "accept" })
        expect(yield* (yield* ApprovalService).rules(w.owner.id, w.bot.id)).toMatchObject([{ pattern: "rm r1" }])
        yield* event(w.bot.id, w.turnId, done("Cleaned"))
        yield* waitFor(states(w.bot.id), (s) => s === "completed")
        // Into the reply it had begun.
        const replies = (yield* everything(w.owner, w.chat.id)).filter((m) => m.kind === "bot-reply")
        expect(replies).toMatchObject([{ body: "Cleaned", streaming: false }])
        yield* answersNext(w, back)
        expect(tags(back)).toEqual(["ResumeTurn", "Respond", "StartTurn"])
      }),
    ),
  120_000,
)

it.live(
  "the server restarts, and the computer comes back only later: the card waits, and a new message too",
  () =>
    restarted(waiting(["r1"]), (w) =>
      Effect.gen(function* () {
        yield* send(w.owner.id, w.chat.id, "still there?")
        yield* waitFor(states(w.bot.id), (s) => s === "awaiting-approval,queued")
        const [card] = yield* cards(w.turnId)
        expect(card!.c).toBe("r1 pending")
        const back = yield* fakeConnector(w.connectorId, ["r1"])
        yield* until(
          () => first(back, "ResumeTurn"),
          (c) => c !== undefined,
        )
        yield* decide(w, card!.id)
        yield* event(w.bot.id, w.turnId, done("ok"))
        yield* until(
          () => back.starts().length,
          (n) => n === 1,
        )
      }),
    ),
  120_000,
)

it.live(
  "the server restarts while a turn works: T3's run is stopped before the next one",
  () =>
    restarted(running(["r1"]), (w) =>
      Effect.gen(function* () {
        const back = yield* fakeConnector(w.connectorId, [])
        yield* answersNext(w, back)
        expect(yield* states(w.bot.id)).toBe("interrupted,starting")
        expect(tags(back)).toEqual(["Stop", "StartTurn"])
      }),
    ),
  120_000,
)

it.live(
  "an automation's run that waits for an Approval goes on after a restart, and its result is posted",
  () =>
    restarted(
      Effect.gen(function* () {
        const w = yield* teamWorld
        w.fake.config.holds = ["r1"]
        yield* setCapabilities(w.connectorId, [CAPABILITY_RESUME])
        const automations = yield* AutomationService
        const a = yield* automations.save(w.owner.id, w.a.id, null, {
          name: "Tidy",
          enabled: true,
          when: { _tag: "interval", minutes: 60 } as never,
          prompt: "Tidy up",
          target: { _tag: "conversation", conversationId: w.cid },
          activeHours: null,
          timeZone: "UTC",
          thread: "fresh",
          skipIfNothingNew: true,
        })
        yield* automations.runNow(w.owner.id, a.id, null)
        yield* schedulerRound
        yield* until(
          () => w.fake.starts().length,
          (n) => n === 1,
        )
        const turnId = w.fake.starts()[0]!.turnId
        const sql = yield* SqlClient.SqlClient
        yield* waitFor(
          sql<{ t3: string | null }>`SELECT t3_thread_id AS t3 FROM bot_turns WHERE id = ${turnId}`,
          (r) => r[0]?.t3 != null,
        )
        yield* event(w.a.id, turnId, asks("r1"))
        yield* waitFor(cards(turnId), (c) => c.length === 1)
        return { w, turnId, automationId: a.id }
      }),
      ({ w, turnId, automationId }) =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient
          const back = yield* fakeConnector(w.connectorId, ["r1"])
          yield* until(
            () => first(back, "ResumeTurn"),
            (c) => c !== undefined,
          )
          yield* event(w.a.id, turnId, asks("r1"))
          const [card] = yield* cards(turnId)
          yield* decide(w, card!.id)
          yield* event(w.a.id, turnId, done("All tidy"))
          // T3 names it after our own English prompt; the Thread keeps the task's name.
          yield* event(w.a.id, turnId, (t) => ({ _tag: "ThreadTitled", turnId: t, title: "Tidy every 60 min" }))
          yield* waitFor(turnRow(turnId), (r) => r?.state === "completed")
          expect(yield* everything(w.owner, w.cid)).toContainEqual(
            expect.objectContaining({ body: "All tidy", kind: "bot-reply" }),
          )
          expect(
            yield* sql`SELECT thread_title FROM messages WHERE ref = 'automation-run' AND conversation_id = ${w.cid}`,
          ).toEqual([{ threadTitle: null }])
          expect(yield* sql`SELECT outcome FROM automation_runs WHERE automation_id = ${automationId}`).toEqual([
            { outcome: "posted" },
          ])
        }),
    ),
  120_000,
)
