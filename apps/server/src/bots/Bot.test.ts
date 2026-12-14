import { it } from "@effect/vitest"
import type { BotId, LiveEvent, T3RequestId, TurnEvent, TurnId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import {
  as,
  botStatus,
  botWorld,
  fakeConnector,
  history,
  makeConnector,
  turnStates,
  until,
  waitFor,
} from "../../test/bots.ts"
import { flush, listen, person, send, TestApp } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { ApprovalService } from "./ApprovalService.ts"
import { Bot, MAX_QUEUE } from "./Bot.ts"
import { BotService } from "./BotService.ts"

const req = (n: number) => `req-${n}` as T3RequestId
const text =
  (t: string) =>
  (turnId: TurnId): TurnEvent => ({ _tag: "Text", turnId, text: t })
const done =
  (t: string) =>
  (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text: t })
const step =
  (title: string, detail: string | null) =>
  (turnId: TurnId): TurnEvent => ({
    _tag: "Step",
    turnId,
    step: { kind: "command", title, detail },
  })
const ask =
  (n: number, summary: string, tool = "command") =>
  (turnId: TurnId): TurnEvent => ({
    _tag: "ApprovalRequested",
    turnId,
    requestId: req(n),
    tool,
    summary,
    detail: null,
  })

/** The owner's world plus a second person in a Group room the Bot is in. */
const roomWorld = (replyIn: "mention" | "mention-or-reply" = "mention") =>
  Effect.gen(function* () {
    const w = yield* botWorld(replyIn)
    const groups = yield* GroupService
    const ben = yield* person("ben")
    const { group, room } = yield* groups.create(w.owner.id, "Team", "general")
    const invite = yield* groups.createInvite(w.owner.id, group.id, 3_600_000, null)
    yield* groups.join(ben.id, invite.code)
    yield* groups.addBot(w.owner.id, group.id, w.bot.id)
    return { ...w, ben, group, room, cid: room.conversationId }
  })

/**
 * An ordering point instead of a timed wait: a round trip through the Bot's entity returns only after every
 * message sent to it before has been handled, and `flush` lets the fibers those handlers forked run.
 */
const settle = (botId: BotId) =>
  Effect.flatMap(Bot.client, (client) =>
    // An event for no turn is ignored, but it still waits its turn behind everything sent before.
    client(botId).TurnEvent({ event: { _tag: "Text", turnId: "t_none" as TurnId, text: "" } }),
  ).pipe(Effect.orDie, Effect.andThen(flush))

/** The T3 thread id of the Bot's latest turn is saved once the start result was processed. */
const threadKnown = (botId: BotId) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    waitFor(
      sql<{ t3ThreadId: string | null }>`SELECT t3_thread_id FROM bot_turns WHERE bot_id = ${botId}`,
      (rows) => rows.length > 0 && rows.every((r) => r.t3ThreadId !== null),
    ),
  )

it.layer(TestApp, { timeout: 120_000 })("Bot entity", (it) => {
  it.effect("a DM runs a turn: the reply streams into one message, steps land in its thread", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      const seen = yield* listen(owner.id)
      expect((yield* botStatus(bot.id)).state).toBe("idle")

      yield* send(owner.id, chat.id, "hello there")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      const start = fake.starts()[0]!
      // First turn: no T3 thread yet; the prompt is the person's message prefixed with their name.
      expect(start).toMatchObject({
        t3ThreadId: null,
        text: "ann: hello there",
        projectId: "proj-1",
        title: "Nawah · Pony",
      })
      expect((yield* botStatus(bot.id)).state).toBe("working")

      // The reply exists at once: empty and streaming.
      const [, reply0] = yield* history(owner, chat.id)
      expect(reply0).toMatchObject({
        kind: "bot-reply",
        authorId: bot.id,
        body: "",
        streaming: true,
        botTurnId: start.turnId,
      })

      yield* fake.emit(bot.id, text("Hel"))
      yield* fake.emit(bot.id, text("Hello!"))
      yield* fake.emit(bot.id, step("ls", "a.txt"))
      yield* until(
        () => seen.filter((e) => e._tag === "BotStep").length,
        (n) => n === 1,
      )

      const streaming = (yield* history(owner, chat.id)).filter((m) => m.kind === "bot-reply")
      expect(streaming).toHaveLength(1)
      expect(streaming[0]).toMatchObject({ body: "Hello!", streaming: true, replyCount: 1 })
      const thread = yield* (yield* MessageService).thread(owner.id, streaming[0]!.id, null, 10)
      expect(thread.replies).toHaveLength(1)
      expect(thread.replies[0]).toMatchObject({ kind: "bot-step", body: "ls\na.txt", ref: "command", authorId: bot.id })

      yield* fake.emit(bot.id, done("Hello! Done."))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      const final = (yield* history(owner, chat.id)).filter((m) => m.kind === "bot-reply")
      expect(final).toHaveLength(1)
      expect(final[0]).toMatchObject({ body: "Hello! Done.", streaming: false })
      expect(yield* botStatus(bot.id)).toEqual({ state: "idle", detail: null })

      const states = seen.filter(
        (e): e is Extract<LiveEvent, { _tag: "BotStatusChanged" }> => e._tag === "BotStatusChanged",
      )
      expect(states.map((e) => e.status.state)).toEqual(["working", "idle"])
      // Every update of the one reply went out as MessageUpserted of the same message.
      const upserts = seen.filter((e) => e._tag === "MessageUpserted" && e.message.id === streaming[0]!.id)
      expect(upserts.length).toBeGreaterThanOrEqual(4)
    }),
  )

  it.effect("the next turn in the same conversation reuses the T3 thread", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      yield* send(owner.id, chat.id, "one")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, done("ok"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      yield* send(owner.id, chat.id, "two")
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(fake.starts()[1]!.t3ThreadId).toBe("t3-thread-1")
    }),
  )

  it.effect("turns run one at a time, in order", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      yield* send(owner.id, chat.id, "first")
      yield* send(owner.id, chat.id, "second")
      yield* send(owner.id, chat.id, "third")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(fake.starts()[0]!.text).toBe("ann: first")
      expect(yield* botStatus(bot.id)).toEqual({ state: "working", detail: "2 waiting" })
      // Nothing else starts while the first runs.
      yield* settle(bot.id)
      expect(fake.starts()).toHaveLength(1)

      yield* fake.emit(bot.id, done("a"))
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(fake.starts()[1]!.text).toBe("ann: second")
      expect((yield* botStatus(bot.id)).detail).toBe("1 waiting")
      yield* fake.emit(bot.id, done("b"))
      yield* until(
        () => fake.starts().length,
        (n) => n === 3,
      )
      expect(fake.starts()[2]!.text).toBe("ann: third")
      yield* fake.emit(bot.id, done("c"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed,completed,completed")
      expect(yield* botStatus(bot.id)).toEqual({ state: "idle", detail: null })
    }),
  )

  it.effect("in a room any member can @mention the Bot; it gets what it missed, then the trigger", () =>
    Effect.gen(function* () {
      const { owner, ben, bot, cid, fake } = yield* roomWorld()
      yield* send(ben.id, cid, "deploy failed")
      yield* send(owner.id, cid, "looking")
      // Not mentioned: no turn.
      yield* settle(bot.id)
      expect(fake.starts()).toHaveLength(0)

      yield* send(ben.id, cid, `@${bot.handle} what happened?`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(fake.starts()[0]!.text).toBe(`ben: deploy failed\nann: looking\n\nben: @${bot.handle} what happened?`)
      expect(fake.starts()[0]!.title).toBe("Nawah · #general")
      yield* fake.emit(bot.id, done("a deploy failed"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")

      // Second mention: only what was said since the previous trigger (not the Bot's own reply).
      yield* send(ben.id, cid, "and now?")
      yield* send(owner.id, cid, `@${bot.handle} summary`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(fake.starts()[1]!.text).toBe(`ben: and now?\n\nann: @${bot.handle} summary`)
      // One T3 thread per Nawah conversation.
      expect(fake.starts()[1]!.t3ThreadId).toBe("t3-thread-1")
    }),
  )

  it.effect("the room context is at most 20 messages, the latest ones", () =>
    Effect.gen(function* () {
      const { owner, ben, bot, cid, fake } = yield* roomWorld()
      // Two senders: one person may send 20 messages per 10 s.
      for (let i = 1; i <= 25; i++) yield* send(i % 2 ? ben.id : owner.id, cid, `m${i}`)
      yield* send(ben.id, cid, `@${bot.handle} go`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      const lines = fake.starts()[0]!.text.split("\n\n")[0]!.split("\n")
      expect(lines).toHaveLength(20)
      expect(lines[0]).toBe("ann: m6")
      expect(lines.at(-1)).toBe("ben: m25")
    }),
  )

  it.effect("a Bot never triggers on its own messages", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      yield* send(owner.id, chat.id, "hi")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, text(`@${bot.handle} talking to myself`))
      yield* fake.emit(bot.id, done(`@${bot.handle} talking to myself`))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      yield* settle(bot.id)
      expect(fake.starts()).toHaveLength(1)
      expect(yield* turnStates(bot.id)).toEqual(["completed"])
    }),
  )

  it.effect("mention-or-reply: a reply in the thread under the Bot's reply triggers it; mention-only does not", () =>
    Effect.gen(function* () {
      for (const replyIn of ["mention-or-reply", "mention"] as const) {
        const { owner, ben, bot, cid, fake } = yield* roomWorld(replyIn)
        yield* send(owner.id, cid, `@${bot.handle} hi`)
        yield* until(
          () => fake.starts().length,
          (n) => n === 1,
        )
        yield* fake.emit(bot.id, done("hello"))
        yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
        const reply = (yield* history(owner, cid)).find((m) => m.kind === "bot-reply")!
        yield* send(ben.id, cid, "and one more thing", { threadRootId: reply.id })
        yield* settle(bot.id)
        expect(fake.starts().length).toBe(replyIn === "mention-or-reply" ? 2 : 1)
      }
    }),
  )

  it.effect("approval: the owner sees it, others don't; Allow once answers accept", () =>
    Effect.gen(function* () {
      const { owner, ben, bot, cid, fake } = yield* roomWorld()
      const seenOwner = yield* listen(owner.id)
      const seenBen = yield* listen(ben.id)
      yield* send(ben.id, cid, `@${bot.handle} write a.txt`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, ask(1, "echo hi > a.txt"))

      const approvals = yield* ApprovalService
      const [approval] = yield* waitFor(approvals.pending(owner.id), (p) => p.length === 1)
      expect(approval).toMatchObject({
        botId: bot.id,
        tool: "command",
        summary: "echo hi > a.txt",
        state: "pending",
        t3RequestId: "req-1",
      })
      expect(yield* botStatus(bot.id)).toEqual({ state: "needs-you", detail: null })
      expect(yield* approvals.pending(ben.id)).toEqual([])

      // The conversation shows a card message that doesn't leak the command; the owner's Inbox has an item.
      const card = (yield* history(ben, cid)).find((m) => m.kind === "approval")!
      expect(card).toMatchObject({ authorId: bot.id, ref: approval!.id, body: "Needs approval" })
      const inbox = yield* (yield* InboxService).list(owner.id, null, 10)
      expect(inbox.find((i) => i.kind === "approval")).toMatchObject({
        approvalId: approval!.id,
        conversationId: cid,
        readAt: null,
      })
      yield* flush
      expect(seenOwner.some((e) => e._tag === "ApprovalUpserted" && e.approval.state === "pending")).toBe(true)
      expect(seenBen.some((e) => e._tag === "ApprovalUpserted")).toBe(false)
      expect(seenBen.some((e) => e._tag === "InboxCreated")).toBe(false)

      const decided = yield* (yield* as(owner.id))["approvals.decide"]({
        approvalId: approval!.id,
        decision: "allow-once",
      })
      expect(decided).toMatchObject({ state: "allowed", decidedBy: owner.id })
      const respond = fake.commands.find((c) => c._tag === "Respond")
      expect(respond).toMatchObject({ decision: "accept", requestId: "req-1", t3ThreadId: "t3-thread-1" })
      expect(yield* botStatus(bot.id)).toEqual({ state: "working", detail: null })
      expect((yield* history(ben, cid)).find((m) => m.kind === "approval")!.body).toBe("Allowed")
      expect(
        (yield* (yield* InboxService).list(owner.id, null, 10)).find((i) => i.kind === "approval")!.readAt,
      ).not.toBeNull()
      expect(yield* approvals.pending(owner.id)).toEqual([])
      // Allow once stores no rule.
      expect(yield* approvals.rules(owner.id, bot.id)).toEqual([])

      yield* fake.emit(bot.id, done("written"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
    }),
  )

  it.effect(
    "Always allow answers acceptAlways, stores a rule, and the next matching request is answered by the rule",
    () =>
      Effect.gen(function* () {
        const { owner, bot, chat, fake } = yield* botWorld()
        const approvals = yield* ApprovalService
        yield* send(owner.id, chat.id, "run the tests")
        yield* until(
          () => fake.starts().length,
          (n) => n === 1,
        )
        yield* fake.emit(bot.id, ask(1, "pnpm test"))
        const [approval] = yield* waitFor(approvals.pending(owner.id), (p) => p.length === 1)
        yield* (yield* as(owner.id))["approvals.decide"]({ approvalId: approval!.id, decision: "always-allow" })
        expect(fake.commands.find((c) => c._tag === "Respond")).toMatchObject({ decision: "acceptAlways" })
        expect(yield* approvals.rules(owner.id, bot.id)).toMatchObject([
          { tool: "command", pattern: "pnpm test", createdBy: owner.id },
        ])
        yield* fake.emit(bot.id, done("passed"))
        yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")

        yield* send(owner.id, chat.id, "again")
        yield* until(
          () => fake.starts().length,
          (n) => n === 2,
        )
        yield* fake.emit(bot.id, ask(2, " pnpm test\n"))
        const responds = () => fake.commands.filter((c) => c._tag === "Respond")
        yield* until(
          () => responds().length,
          (n) => n === 2,
        )
        expect(responds()[1]).toMatchObject({ decision: "accept", requestId: "req-2" })
        // No approval was created; the Bot says it was allowed by the rule, in the Task thread.
        expect(yield* approvals.pending(owner.id)).toEqual([])
        const reply = (yield* history(owner, chat.id)).filter((m) => m.kind === "bot-reply")[1]!
        const thread = yield* (yield* MessageService).thread(owner.id, reply.id, null, 10)
        expect(thread.replies.map((m) => m.body)).toEqual(["Allowed by your rule\n pnpm test\n"])
        expect(yield* botStatus(bot.id)).toEqual({ state: "working", detail: null })

        // A different request is still asked.
        yield* fake.emit(bot.id, ask(3, "rm -rf node_modules"))
        yield* waitFor(approvals.pending(owner.id), (p) => p.length === 1)
        expect(yield* botStatus(bot.id)).toEqual({ state: "needs-you", detail: null })
      }),
  )

  it.effect("Deny answers decline and the turn ends cleanly", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      const approvals = yield* ApprovalService
      yield* send(owner.id, chat.id, "delete everything")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, ask(1, "rm -rf /tmp/x"))
      const [approval] = yield* waitFor(approvals.pending(owner.id), (p) => p.length === 1)
      const denied = yield* (yield* as(owner.id))["approvals.decide"]({ approvalId: approval!.id, decision: "deny" })
      expect(denied.state).toBe("denied")
      expect(fake.commands.find((c) => c._tag === "Respond")).toMatchObject({ decision: "decline" })
      expect(yield* approvals.rules(owner.id, bot.id)).toEqual([])
      yield* fake.emit(bot.id, done("Understood, I didn't delete anything."))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      const reply = (yield* history(owner, chat.id)).find((m) => m.kind === "bot-reply")!
      expect(reply).toMatchObject({ body: "Understood, I didn't delete anything.", streaming: false })
      expect((yield* history(owner, chat.id)).find((m) => m.kind === "approval")!.body).toBe("Denied")
      expect(yield* botStatus(bot.id)).toEqual({ state: "idle", detail: null })
    }),
  )

  it.effect("a pending approval expires when the turn ends, and can't be decided any more", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      const approvals = yield* ApprovalService
      yield* send(owner.id, chat.id, "go")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, ask(1, "ls"))
      const [approval] = yield* waitFor(approvals.pending(owner.id), (p) => p.length === 1)
      yield* fake.emit(bot.id, (turnId) => ({ _tag: "Failed", turnId, reason: "T3 crashed" }))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "failed")
      expect((yield* approvals.get(owner.id, approval!.id)).state).toBe("expired")
      expect(yield* approvals.pending(owner.id)).toEqual([])
      expect((yield* history(owner, chat.id)).find((m) => m.kind === "approval")!.body).toBe("Expired")
      const reply = (yield* history(owner, chat.id)).find((m) => m.kind === "bot-reply")!
      expect(reply).toMatchObject({ body: "Failed: T3 crashed", streaming: false })
      const error = yield* Effect.flip(
        (yield* as(owner.id))["approvals.decide"]({ approvalId: approval!.id, decision: "allow-once" }),
      )
      expect(error._tag).toBe("Conflict")
      expect(fake.commands.some((c) => c._tag === "Respond")).toBe(false)
    }),
  )

  it.effect("a failed StartTurn becomes the Bot's reply and the next message still runs", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      fake.config.startError = "This project has no thread yet. Start one in T3."
      yield* send(owner.id, chat.id, "hello")
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "failed")
      const reply = (yield* history(owner, chat.id)).find((m) => m.kind === "bot-reply")!
      expect(reply).toMatchObject({
        body: "Couldn't start this turn: This project has no thread yet. Start one in T3.",
        streaming: false,
      })
      // The status follows the turn a moment later.
      yield* waitFor(botStatus(bot.id), (s) => s.state === "idle")

      fake.config.startError = null
      yield* send(owner.id, chat.id, "hello again")
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      yield* fake.emit(bot.id, done("hi"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "failed,completed")
    }),
  )

  it.effect("Stop ends the running turn, tells T3, and ignores what T3 still sends", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      yield* send(owner.id, chat.id, "long job")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, text("Working on"))
      const turnId = fake.starts()[0]!.turnId
      // The start result is processed on its own fiber; the thread id is known once it has.
      yield* threadKnown(bot.id)
      yield* (yield* as(owner.id))["bots.stop"]({ botId: bot.id, turnId })
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "stopped")
      yield* until(
        () => fake.commands.filter((c) => c._tag === "Stop").length,
        (n) => n === 1,
      )
      expect(fake.commands.find((c) => c._tag === "Stop")).toMatchObject({ turnId, t3ThreadId: "t3-thread-1" })
      const reply = (yield* history(owner, chat.id)).find((m) => m.kind === "bot-reply")!
      expect(reply).toMatchObject({ body: "Working on\n\nStopped.", streaming: false })
      expect(yield* botStatus(bot.id)).toEqual({ state: "idle", detail: null })
      yield* fake.emit(bot.id, text("late text"))
      yield* settle(bot.id)
      expect((yield* history(owner, chat.id)).find((m) => m.kind === "bot-reply")!.body).toBe("Working on\n\nStopped.")
    }),
  )

  it.effect("Stop on a queued turn removes it without running it", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      yield* send(owner.id, chat.id, "first")
      yield* send(owner.id, chat.id, "second")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      const sql = yield* SqlClient.SqlClient
      const [queued] = yield* sql<{
        id: string
      }>`SELECT id FROM bot_turns WHERE bot_id = ${bot.id} AND state = 'queued'`
      yield* (yield* as(owner.id))["bots.stop"]({ botId: bot.id, turnId: queued!.id as TurnId })
      expect(yield* botStatus(bot.id)).toEqual({ state: "working", detail: null })
      yield* fake.emit(bot.id, done("a"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed,stopped")
      yield* settle(bot.id)
      expect(fake.starts()).toHaveLength(1)
    }),
  )

  it.effect("connector down: the Bot is off and messages wait; they run once it is back", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake, connectorId } = yield* botWorld()
      const seen = yield* listen(owner.id)
      yield* fake.drop
      yield* waitFor(botStatus(bot.id), (s) => s.state === "off")
      expect(yield* botStatus(bot.id)).toEqual({ state: "off", detail: "off, messages wait" })

      yield* send(owner.id, chat.id, "are you there?")
      yield* send(owner.id, chat.id, "hello?")
      yield* settle(bot.id)
      expect(fake.starts()).toHaveLength(0)
      expect(yield* turnStates(bot.id)).toEqual(["queued", "queued"])

      const back = yield* fakeConnector(connectorId)
      yield* until(
        () => back.starts().length,
        (n) => n === 1,
      )
      expect(back.starts()[0]!.text).toBe("ann: are you there?")
      expect((yield* botStatus(bot.id)).state).toBe("working")
      yield* back.emit(bot.id, done("yes"))
      yield* until(
        () => back.starts().length,
        (n) => n === 2,
      )
      expect(back.starts()[1]!.text).toBe("ann: hello?")
      yield* back.emit(bot.id, done("still yes"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed,completed")
      expect(yield* botStatus(bot.id)).toEqual({ state: "idle", detail: null })
      const states = seen
        .filter((e): e is Extract<LiveEvent, { _tag: "BotStatusChanged" }> => e._tag === "BotStatusChanged")
        .map((e) => e.status.state)
      expect(states[0]).toBe("off")
      expect(states).toContain("working")
      expect(states.at(-1)).toBe("idle")
    }),
  )

  it.effect(
    "connector drops mid-turn: the turn is interrupted, and the Bot answers the next message after a reconnect",
    () =>
      Effect.gen(function* () {
        const { owner, bot, chat, fake, connectorId } = yield* botWorld()
        yield* send(owner.id, chat.id, "start something")
        yield* until(
          () => fake.starts().length,
          (n) => n === 1,
        )
        yield* fake.emit(bot.id, text("Starting"))
        yield* threadKnown(bot.id)
        yield* fake.drop
        yield* waitFor(turnStates(bot.id), (s) => s.join() === "interrupted")
        const reply = (yield* history(owner, chat.id)).find((m) => m.kind === "bot-reply")!
        expect(reply).toMatchObject({ body: "Starting\n\nInterrupted: your computer went offline.", streaming: false })
        expect((yield* botStatus(bot.id)).state).toBe("off")
        const back = yield* fakeConnector(connectorId)
        yield* send(owner.id, chat.id, "try again")
        yield* until(
          () => back.starts().length,
          (n) => n === 1,
        )
        // The T3 thread of the interrupted turn is reused.
        expect(back.starts()[0]!.t3ThreadId).toBe("t3-thread-1")
      }),
  )

  it.effect("a turn that never got a T3 thread is replayed after the reconnect, into the same reply", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake, connectorId } = yield* botWorld()
      fake.config.answerStart = false
      yield* send(owner.id, chat.id, "do it")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.drop
      yield* waitFor(botStatus(bot.id), (s) => s.state === "off")
      expect(yield* turnStates(bot.id)).toEqual(["queued"])

      const back = yield* fakeConnector(connectorId)
      yield* until(
        () => back.starts().length,
        (n) => n === 1,
      )
      expect(back.starts()[0]).toMatchObject({ turnId: fake.starts()[0]!.turnId, text: "ann: do it", t3ThreadId: null })
      yield* back.emit(bot.id, done("done"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      const replies = (yield* history(owner, chat.id)).filter((m) => m.kind === "bot-reply")
      expect(replies).toHaveLength(1)
      expect(replies[0]).toMatchObject({ body: "done", streaming: false })
    }),
  )

  it.effect("events for a turn that isn't running are ignored", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      yield* send(owner.id, chat.id, "hi")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, done("ok"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      // A late, repeated Completed and an event for an unknown turn change nothing.
      yield* fake.emit(bot.id, done("again"), 0)
      yield* fake.emit(bot.id, () => ({ _tag: "Text", turnId: "t_unknown" as TurnId, text: "x" }))
      yield* settle(bot.id)
      expect((yield* history(owner, chat.id)).find((m) => m.kind === "bot-reply")!.body).toBe("ok")
    }),
  )

  it.effect("a full queue answers 'busy' with a system message and starts no turn", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      yield* fake.drop
      yield* waitFor(botStatus(bot.id), (s) => s.state === "off")
      const trigger = yield* send(owner.id, chat.id, "ping")
      const client = (yield* Bot.client)(bot.id)
      // `ping` already queued one turn.
      for (let i = 1; i < MAX_QUEUE + 3; i++) yield* client.Trigger({ conversationId: chat.id, messageId: trigger.id })
      expect(yield* turnStates(bot.id)).toHaveLength(MAX_QUEUE)
      const busy = (yield* history(owner, chat.id)).filter((m) => m.kind === "system")
      expect(busy.map((m) => m.body)).toEqual(Array(3).fill("Pony is busy; try again later"))
      expect(busy[0]!.authorId).toBe(bot.id)
    }),
  )

  it.effect("on activation, queued turns past the cap are failed and the rest wait", () =>
    Effect.gen(function* () {
      const owner = yield* person("ann")
      const { connectorId } = yield* makeConnector(owner)
      const fake = yield* fakeConnector(connectorId)
      const bots = yield* BotService
      const bot = yield* bots.create(owner.id, {
        connectorId,
        t3ProjectId: "proj-1" as never,
        handle: `cap${Math.random().toString(36).slice(2, 8)}`,
        displayName: "Cap",
        replyIn: "mention",
      })
      const chat = yield* bots.openChat(owner.id, bot.id)
      const sql = yield* SqlClient.SqlClient
      for (let i = 0; i < MAX_QUEUE + 10; i++)
        yield* sql`INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, state, started_at)
                   VALUES (${`t_${String(i).padStart(3, "0")}`}, ${bot.id}, ${chat.id}, 'm_x', 'queued', ${i})`
      // The computer going away is the first message to the Bot: it activates its entity, offline.
      yield* fake.drop
      const states = yield* turnStates(bot.id)
      expect(states.filter((s) => s === "queued")).toHaveLength(MAX_QUEUE)
      expect(states.filter((s) => s === "failed")).toHaveLength(10)
      expect(states.slice(0, MAX_QUEUE).every((s) => s === "queued")).toBe(true)
    }),
  )

  it.effect("deleting a Bot stops its running turn and drops its queue", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      yield* send(owner.id, chat.id, "first")
      yield* send(owner.id, chat.id, "second")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, text("working"))
      yield* (yield* as(owner.id))["bots.delete"]({ botId: bot.id })
      yield* until(
        () => fake.commands.filter((c) => c._tag === "Stop").length,
        (n) => n === 1,
      )
      expect(fake.commands.find((c) => c._tag === "Stop")).toMatchObject({
        turnId: fake.starts()[0]!.turnId,
        t3ThreadId: "t3-thread-1",
      })
      // The queued turn never starts, even when the computer reports the first one finished.
      yield* fake.emit(bot.id, done("late"))
      yield* settle(bot.id)
      expect(fake.starts()).toHaveLength(1)
    }),
  )

  it.effect("a trigger deleted before its turn starts ends as stopped, without a reply or a StartTurn", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake, connectorId } = yield* botWorld()
      yield* fake.drop
      yield* waitFor(botStatus(bot.id), (s) => s.state === "off")
      const trigger = yield* send(owner.id, chat.id, "oops, wrong chat")
      yield* send(owner.id, chat.id, "the real one")
      yield* (yield* MessageService).delete(owner.id, trigger.id)

      const back = yield* fakeConnector(connectorId)
      yield* until(
        () => back.starts().length,
        (n) => n === 1,
      )
      expect(back.starts()[0]!.text).toBe("ann: the real one")
      yield* back.emit(bot.id, done("ok"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "stopped,completed")
      expect((yield* history(owner, chat.id)).filter((m) => m.kind === "bot-reply")).toHaveLength(1)
    }),
  )

  it.effect("Always allow sends acceptAlways for the pending request and the same turn keeps running", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      const approvals = yield* ApprovalService
      yield* send(owner.id, chat.id, "write the file")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, ask(1, "echo hi > qa-always.txt"))
      const [approval] = yield* waitFor(approvals.pending(owner.id), (p) => p.length === 1)
      yield* (yield* as(owner.id))["approvals.decide"]({ approvalId: approval!.id, decision: "always-allow" })
      const turnId = fake.starts()[0]!.turnId
      const responds = fake.commands.filter((c) => c._tag === "Respond")
      // Exactly one answer, for this request, on this turn's T3 thread: the server doesn't end or restart the turn.
      expect(responds).toHaveLength(1)
      expect(responds[0]).toMatchObject({
        decision: "acceptAlways",
        requestId: "req-1",
        turnId,
        t3ThreadId: "t3-thread-1",
      })
      expect(fake.commands.some((c) => c._tag === "Stop")).toBe(false)
      expect(yield* turnStates(bot.id)).toEqual(["running"])
      expect(yield* botStatus(bot.id)).toEqual({ state: "working", detail: null })
      // The turn goes on: its later text and completion are taken as before.
      yield* fake.emit(bot.id, text("writing"))
      yield* fake.emit(bot.id, done("wrote it"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
    }),
  )

  it.effect("deleting a Bot while its StartTurn is in flight stops the T3 turn when it starts late", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      fake.config.answerStart = false
      yield* send(owner.id, chat.id, "first")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* (yield* as(owner.id))["bots.delete"]({ botId: bot.id })
      yield* fake.registry.complete(fake.session, {
        commandId: fake.starts()[0]!.commandId,
        ok: true,
        error: null,
        t3ThreadId: "t3-late" as never,
      })
      yield* until(
        () => fake.commands.filter((c) => c._tag === "Stop").length,
        (n) => n === 1,
      )
      expect(fake.commands.find((c) => c._tag === "Stop")).toMatchObject({ t3ThreadId: "t3-late" })
    }),
  )

  it.effect("deleting a Bot finalizes its running reply in a Group room", () =>
    Effect.gen(function* () {
      const { owner, bot, fake } = yield* botWorld()
      const groups = yield* GroupService
      const { group, room } = yield* groups.create(owner.id, "Team", "general")
      yield* groups.addBot(owner.id, group.id, bot.id)
      const handle = (yield* (yield* BotService).load(bot.id))!.handle
      yield* send(owner.id, room.conversationId, `@${handle} hi`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, text("working"))
      yield* (yield* as(owner.id))["bots.delete"]({ botId: bot.id })
      const reply = (yield* history(owner, room.conversationId)).find((m) => m.authorId === String(bot.id))
      expect(reply).toMatchObject({ body: "working\n\nStopped: the Bot was deleted.", streaming: false })
    }),
  )

  it.effect("a rule is found among more than 500 rules", () =>
    Effect.gen(function* () {
      const { owner, bot } = yield* botWorld()
      const approvals = yield* ApprovalService
      for (let i = 0; i < 501; i++) yield* approvals.addRule(bot.id, "command", `cmd ${i}`, owner.id)
      expect(yield* approvals.isAllowed(bot.id, "command", "cmd 500")).toBe(true)
      expect(yield* approvals.isAllowed(bot.id, "command", "cmd 0")).toBe(true)
      expect(yield* approvals.isAllowed(bot.id, "command", "cmd 501")).toBe(false)
    }),
  )

  it.effect("a rule for one command does not allow the same words split by a newline", () =>
    Effect.gen(function* () {
      const { owner, bot } = yield* botWorld()
      const approvals = yield* ApprovalService
      yield* approvals.addRule(bot.id, "command", "echo hi rm -rf ~", owner.id)
      expect(yield* approvals.isAllowed(bot.id, "command", "  echo hi rm -rf ~\n")).toBe(true)
      expect(yield* approvals.isAllowed(bot.id, "command", "echo hi\nrm -rf ~")).toBe(false)
    }),
  )
})
