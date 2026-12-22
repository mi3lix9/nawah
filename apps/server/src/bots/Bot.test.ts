import { it } from "@effect/vitest"
import {
  GROUP_EVENT_REF,
  type Answers,
  type BotId,
  type LiveEvent,
  type Question,
  type T3RequestId,
  type TurnEvent,
  type TurnId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import {
  as,
  botStatus,
  botWorld,
  fakeConnector,
  everything,
  history,
  makeConnector,
  thread,
  turnStates,
  until,
  waitFor,
  promptBody,
} from "../../test/bots.ts"
import { flush, listen, person, send, TestApp } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { PinService } from "../messages/PinService.ts"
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
    const { group, room } = yield* groups.create(w.owner.id, "Team", "general", [])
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
  it.effect("T3's title names the Bot's thread and sends the trigger as titleSeed; a member's name wins", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      const messages = yield* MessageService
      const hello = yield* send(owner.id, chat.id, "deploy failed")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(fake.starts()[0]).toMatchObject({ titleSeed: "deploy failed" })
      const titled =
        (title: string) =>
        (turnId: TurnId): TurnEvent => ({ _tag: "ThreadTitled", turnId, title })
      yield* fake.emit(bot.id, titled("Fix the deploy"))
      yield* settle(bot.id)
      expect((yield* thread(owner, hello.id)).root.threadTitle).toBe("Fix the deploy")
      yield* messages.rename(owner.id, hello.id, "Mine")
      yield* fake.emit(bot.id, titled("T3 renamed it"))
      yield* settle(bot.id)
      expect((yield* thread(owner, hello.id)).root.threadTitle).toBe("Mine")
    }),
  )

  it.effect("the titleSeed goes out again while no turn of the thread has completed", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      const one = yield* send(owner.id, chat.id, "deploy failed")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, (turnId) => ({ _tag: "Failed", turnId, reason: "T3 crashed" }))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "failed")
      yield* send(owner.id, chat.id, "try again", { threadRootId: one.id })
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(fake.starts()[1]).toMatchObject({ t3ThreadId: "t3-thread-1", titleSeed: "deploy failed" })
      yield* fake.emit(bot.id, done("ok"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "failed,completed")
      yield* send(owner.id, chat.id, "and more", { threadRootId: one.id })
      yield* until(
        () => fake.starts().length,
        (n) => n === 3,
      )
      expect(fake.starts()[2]).not.toHaveProperty("titleSeed")
    }),
  )

  it.effect("a title that arrives after the turn ended still names the thread; one for an unknown turn does not", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      const hello = yield* send(owner.id, chat.id, "deploy failed")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, done("ok"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      const titled =
        (title: string, turn?: string) =>
        (turnId: TurnId): TurnEvent => ({ _tag: "ThreadTitled", turnId: (turn ?? turnId) as TurnId, title })
      yield* fake.emit(bot.id, titled("Not mine", "t_unknown"))
      yield* settle(bot.id)
      expect((yield* thread(owner, hello.id)).root.threadTitle).toBeNull()
      yield* fake.emit(bot.id, titled("Fix the deploy"))
      yield* settle(bot.id)
      expect((yield* thread(owner, hello.id)).root.threadTitle).toBe("Fix the deploy")
    }),
  )

  it.effect("another Bot's turn id can't title this Bot's thread", () =>
    Effect.gen(function* () {
      const mine = yield* botWorld()
      const other = yield* botWorld()
      const hello = yield* send(mine.owner.id, mine.chat.id, "hi")
      const theirs = yield* send(other.owner.id, other.chat.id, "hey")
      yield* until(
        () => other.fake.starts().length,
        (n) => n === 1,
      )
      const foreign = other.fake.starts()[0]!.turnId
      yield* (yield* Bot.client)(mine.bot.id).TurnEvent({
        event: { _tag: "ThreadTitled", turnId: foreign, title: "Hijacked" },
      })
      yield* settle(mine.bot.id)
      expect((yield* thread(mine.owner, hello.id)).root.threadTitle).toBeNull()
      expect((yield* thread(other.owner, theirs.id)).root.threadTitle).toBeNull()
    }),
  )

  it.effect("a DM runs a turn: the reply streams into one message, steps land in its thread", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      const seen = yield* listen(owner.id)
      expect((yield* botStatus(bot.id)).state).toBe("idle")

      const hello = yield* send(owner.id, chat.id, "hello there")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      const start = fake.starts()[0]!
      // First turn: no T3 thread yet; the prompt is the person's message prefixed with their name.
      expect({ ...start, text: promptBody(start.text) }).toMatchObject({
        t3ThreadId: null,
        text: "ann: hello there",
        projectId: "proj-1",
        title: "Nawah · hello there",
      })
      expect((yield* botStatus(bot.id)).state).toBe("working")

      // The reply exists at once: empty and streaming.
      const [reply0] = (yield* thread(owner, hello.id)).replies
      expect(reply0).toMatchObject({
        kind: "bot-reply",
        authorId: bot.id,
        body: "",
        streaming: true,
        botTurnId: start.turnId,
        threadRootId: hello.id,
        // The thread's root is already on top: no quote.
        replyTo: null,
      })
      // The Bot never writes in the main flow.
      expect((yield* history(owner, chat.id)).map((m) => m.id)).toEqual([hello.id])

      yield* fake.emit(bot.id, text("Hel"))
      yield* fake.emit(bot.id, text("Hello!"))
      yield* fake.emit(bot.id, step("ls", "a.txt"))
      yield* until(
        () => seen.filter((e) => e._tag === "BotStep").length,
        (n) => n === 1,
      )

      // Reply and steps share the one thread of the person's message; BotStep still names the reply.
      const { root, replies } = yield* thread(owner, hello.id)
      expect(replies.map((m) => m.kind)).toEqual(["bot-reply", "bot-step"])
      expect(replies[0]).toMatchObject({ body: "Hello!", streaming: true, threadRootId: hello.id })
      expect(replies[1]).toMatchObject({
        body: "ls\na.txt",
        ref: "command",
        authorId: bot.id,
        threadRootId: hello.id,
      })
      expect(root).toMatchObject({ replyCount: 2 })
      expect(seen.find((e) => e._tag === "BotStep")).toMatchObject({ replyMessageId: replies[0]!.id })

      yield* fake.emit(bot.id, done("Hello! Done."))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      const final = (yield* thread(owner, hello.id)).replies.filter((m) => m.kind === "bot-reply")
      expect(final).toHaveLength(1)
      expect(final[0]).toMatchObject({ body: "Hello! Done.", streaming: false })
      expect(yield* botStatus(bot.id)).toEqual({ state: "idle", detail: null })

      const states = seen.filter(
        (e): e is Extract<LiveEvent, { _tag: "BotStatusChanged" }> => e._tag === "BotStatusChanged",
      )
      expect(states.map((e) => e.status.state)).toEqual(["working", "idle"])
      // Every update of the one reply went out as MessageUpserted of the same message.
      const upserts = seen.filter((e) => e._tag === "MessageUpserted" && e.message.id === final[0]!.id)
      expect(upserts.length).toBeGreaterThanOrEqual(4)
    }),
  )

  it.effect(
    "an Html page lands in the thread as one bot-html message: full source, title as ref, title in the Inbox/quote",
    () =>
      Effect.gen(function* () {
        const { owner, bot, chat, fake } = yield* botWorld()
        const hello = yield* send(owner.id, chat.id, "show me")
        yield* until(
          () => fake.starts().length,
          (n) => n === 1,
        )
        const html = `<p>${"x".repeat(20_000)}</p>`
        yield* fake.emit(bot.id, (turnId) => ({ _tag: "Html", turnId, page: { title: "Report", html } }))
        const page = yield* waitFor(
          Effect.map(thread(owner, hello.id), (t) => t.replies.find((m) => m.kind === "bot-html")),
          (m) => m !== undefined,
        )
        expect(page).toMatchObject({ body: html, ref: "Report", authorId: bot.id, threadRootId: hello.id })

        // Quoting it shows the title, not the source.
        const quoting = yield* (yield* MessageService).send({
          conversationId: chat.id,
          authorId: owner.id,
          body: "nice",
          clientId: null,
          threadRootId: hello.id,
          alsoSentToRoom: false,
          replyToId: page!.id,
        })
        expect(quoting.replyTo?.excerpt).toBe("Report")
        expect(
          (yield* (yield* InboxService).list(owner.id, null, 10)).find((i) => i.messageId === page!.id),
        ).toMatchObject({
          kind: "reply",
          preview: "Report",
        })
      }),
  )

  it.effect("a follow-up in the same thread reuses the T3 thread; a new top-level message starts a new one", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      const one = yield* send(owner.id, chat.id, "one")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, done("ok"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      const two = yield* send(owner.id, chat.id, "two", { threadRootId: one.id })
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(fake.starts()[1]!.t3ThreadId).toBe("t3-thread-1")
      yield* fake.emit(bot.id, done("ok"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed,completed")

      const three = yield* send(owner.id, chat.id, "three")
      yield* until(
        () => fake.starts().length,
        (n) => n === 3,
      )
      expect(fake.starts()[2]!).toMatchObject({ t3ThreadId: null, title: "Nawah · three" })
      yield* fake.emit(bot.id, done("ok"))
      yield* waitFor(turnStates(bot.id), (s) => s.length === 3 && s.every((x) => x === "completed"))
      // The follow-up's answer is in the first thread; the new message got its own.
      const answers = (yield* thread(owner, one.id)).replies.filter((m) => m.kind === "bot-reply")
      // The follow-up's answer quotes the message it answers.
      expect(answers.map((m) => m.replyTo?.id ?? null)).toEqual([null, two.id])
      expect((yield* thread(owner, three.id)).replies.map((m) => m.kind)).toEqual(["bot-reply"])
      expect((yield* history(owner, chat.id)).map((m) => m.id)).toEqual([one.id, three.id])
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
      expect(promptBody(fake.starts()[0]!.text)).toBe("ann: first")
      expect(yield* botStatus(bot.id)).toEqual({ state: "working", detail: "2 waiting" })
      // Nothing else starts while the first runs.
      yield* settle(bot.id)
      expect(fake.starts()).toHaveLength(1)

      yield* fake.emit(bot.id, done("a"))
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(promptBody(fake.starts()[1]!.text)).toBe("ann: second")
      expect((yield* botStatus(bot.id)).detail).toBe("1 waiting")
      yield* fake.emit(bot.id, done("b"))
      yield* until(
        () => fake.starts().length,
        (n) => n === 3,
      )
      expect(promptBody(fake.starts()[2]!.text)).toBe("ann: third")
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

      const ask1 = yield* send(ben.id, cid, `@${bot.handle} what happened?`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(promptBody(fake.starts()[0]!.text)).toBe(
        `ben: deploy failed\nann: looking\n\nben: @${bot.handle} what happened?`,
      )
      expect(fake.starts()[0]!.title).toBe(`Nawah · #general · @${bot.handle} what happened?`)
      yield* fake.emit(bot.id, done("a deploy failed"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      // The answer is in a thread under the mention, never in the room's main flow.
      const flow = (yield* history(owner, cid)).filter((m) => m.ref !== GROUP_EVENT_REF)
      expect(flow.map((m) => m.kind)).toEqual(["text", "text", "text"])
      expect((yield* thread(owner, ask1.id)).replies).toMatchObject([
        { kind: "bot-reply", authorId: bot.id, body: "a deploy failed", threadRootId: ask1.id },
      ])
      // The person whose message got the answer gets the usual "reply in your thread" signal.
      expect((yield* (yield* InboxService).list(ben.id, null, 10)).filter((i) => i.kind === "reply")).toMatchObject([
        { actorId: bot.id, preview: "a deploy failed" },
      ])

      // Second mention: only what was said since the previous trigger (not the Bot's own reply).
      yield* send(ben.id, cid, "and now?")
      yield* send(owner.id, cid, `@${bot.handle} summary`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(promptBody(fake.starts()[1]!.text)).toBe(`ben: and now?\n\nann: @${bot.handle} summary`)
      // A new top-level mention is a new Nawah thread, so a new T3 thread.
      expect(fake.starts()[1]!.t3ThreadId).toBeNull()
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

  it.effect("content messages reach the Bot as their one-line summary, as context and as the trigger", () =>
    Effect.gen(function* () {
      const { owner, ben, bot, cid, fake } = yield* roomWorld()
      yield* send(ben.id, cid, "", {
        content: { _tag: "location", location: { latitude: 1, longitude: 2, title: null, address: null } },
      })
      yield* send(owner.id, cid, "", {
        content: {
          _tag: "poll",
          poll: {
            question: "Lunch?",
            options: [
              { id: "a", text: "x" },
              { id: "b", text: "y" },
            ] as never,
            multiple: false,
            anonymous: false,
          },
        },
      })
      yield* send(ben.id, cid, `@${bot.handle} thoughts?`, {
        content: { _tag: "contact", contact: { name: "Zed", phone: "1", email: null, memberId: null } },
      })
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(promptBody(fake.starts()[0]!.text)).toBe(
        `ben: 📍 Location\nann: 📊 Lunch?\n\nben: 👤 Zed @${bot.handle} thoughts?`,
      )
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

  it.effect("mention-or-reply: a reply in a thread the Bot answered in triggers it; mention-only does not", () =>
    Effect.gen(function* () {
      for (const replyIn of ["mention-or-reply", "mention"] as const) {
        const { owner, ben, bot, cid, fake } = yield* roomWorld(replyIn)
        const root = yield* send(owner.id, cid, `@${bot.handle} hi`)
        yield* until(
          () => fake.starts().length,
          (n) => n === 1,
        )
        yield* fake.emit(bot.id, done("hello"))
        yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
        yield* send(ben.id, cid, "and one more thing", { threadRootId: root.id })
        yield* settle(bot.id)
        expect(fake.starts().length).toBe(replyIn === "mention-or-reply" ? 2 : 1)
        if (replyIn === "mention-or-reply") {
          // Same Nawah thread: same T3 thread, and the answer lands in that thread.
          expect(fake.starts()[1]!.t3ThreadId).toBe("t3-thread-1")
          yield* fake.emit(bot.id, done("sure"))
          yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed,completed")
          const replies = (yield* thread(owner, root.id)).replies
          expect(replies.filter((m) => m.kind === "bot-reply").map((m) => m.body)).toEqual(["hello", "sure"])
        }
      }
    }),
  )

  it.effect("a thread reply where the Bot never answered does not trigger it; nor do its own messages", () =>
    Effect.gen(function* () {
      const { owner, ben, bot, cid, fake } = yield* roomWorld("mention-or-reply")
      const root = yield* send(ben.id, cid, "a plain message")
      yield* send(owner.id, cid, "a reply to it", { threadRootId: root.id })
      yield* send(ben.id, cid, "another one", { threadRootId: root.id })
      yield* settle(bot.id)
      expect(fake.starts()).toHaveLength(0)
      expect(yield* turnStates(bot.id)).toEqual([])

      // The Bot answers in a thread; what it writes there never wakes it.
      const mention = yield* send(ben.id, cid, `@${bot.handle} hi`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, text(`@${bot.handle} talking to myself`))
      yield* fake.emit(bot.id, step("ls", null))
      yield* fake.emit(bot.id, done(`@${bot.handle} talking to myself`))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      yield* settle(bot.id)
      expect(fake.starts()).toHaveLength(1)
      expect((yield* thread(owner, mention.id)).replies.map((m) => m.authorId)).toEqual([bot.id, bot.id])
    }),
  )

  it.effect("mentioned in a person's thread: the first turn gets the thread so far, the next only what is new", () =>
    Effect.gen(function* () {
      const { owner, ben, bot, cid, fake } = yield* roomWorld()
      yield* send(ben.id, cid, "main flow chatter")
      const root = yield* send(ben.id, cid, "deploy failed")
      yield* send(owner.id, cid, "looking", { threadRootId: root.id })
      yield* send(ben.id, cid, `@${bot.handle} why?`, { threadRootId: root.id })
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect({ ...fake.starts()[0]!, text: promptBody(fake.starts()[0]!.text) }).toMatchObject({
        text: `ben: deploy failed\nann: looking\n\nben: @${bot.handle} why?`,
        title: "Nawah · #general · deploy failed",
        t3ThreadId: null,
      })
      yield* fake.emit(bot.id, done("a bad config"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")

      yield* send(owner.id, cid, "fixing it", { threadRootId: root.id })
      yield* send(ben.id, cid, `@${bot.handle} thanks, redeploy?`, { threadRootId: root.id })
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      // Only the thread since the previous trigger there; not the Bot's own reply.
      expect(promptBody(fake.starts()[1]!.text)).toBe(`ann: fixing it\n\nben: @${bot.handle} thanks, redeploy?`)
      expect(fake.starts()[1]!.t3ThreadId).toBe("t3-thread-1")
    }),
  )

  it.effect("approval: the owner sees it, others don't; Allow once answers accept", () =>
    Effect.gen(function* () {
      const { owner, ben, bot, cid, fake } = yield* roomWorld()
      const seenOwner = yield* listen(owner.id)
      const seenBen = yield* listen(ben.id)
      const mention = yield* send(ben.id, cid, `@${bot.handle} write a.txt`)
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
      const card = (yield* everything(ben, cid)).find((m) => m.kind === "approval")!
      expect(card).toMatchObject({
        authorId: bot.id,
        ref: approval!.id,
        body: "Needs approval",
        threadRootId: mention.id,
      })
      const inbox = yield* (yield* InboxService).list(owner.id, null, 10)
      expect(inbox.find((i) => i.kind === "approval")).toMatchObject({
        approvalId: approval!.id,
        conversationId: cid,
        readAt: null,
      })
      yield* flush
      expect(seenOwner.some((e) => e._tag === "ApprovalUpserted" && e.approval.state === "pending")).toBe(true)
      expect(seenBen.some((e) => e._tag === "ApprovalUpserted")).toBe(false)
      // Ben's own thread got the Bot's reply item, but the approval is not his to see.
      expect(seenBen.some((e) => e._tag === "InboxCreated" && e.item.kind === "approval")).toBe(false)
      expect(seenBen.filter((e) => e._tag === "InboxCreated" && e.item.kind === "reply")).toHaveLength(1)

      const decided = yield* (yield* as(owner.id))["approvals.decide"]({
        approvalId: approval!.id,
        decision: "allow-once",
      })
      expect(decided).toMatchObject({ state: "allowed", decidedBy: owner.id })
      const respond = fake.commands.find((c) => c._tag === "Respond")
      expect(respond).toMatchObject({ decision: "accept", requestId: "req-1", t3ThreadId: "t3-thread-1" })
      expect(yield* botStatus(bot.id)).toEqual({ state: "working", detail: null })
      expect((yield* everything(ben, cid)).find((m) => m.kind === "approval")!.body).toBe("Allowed")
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
    "Always allow answers accept (T3 has no acceptAlways), stores a rule, and the next matching request is answered by the rule",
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
        expect(fake.commands.find((c) => c._tag === "Respond")).toMatchObject({ decision: "accept" })
        expect(yield* approvals.rules(owner.id, bot.id)).toMatchObject([
          { tool: "command", pattern: "pnpm test", createdBy: owner.id },
        ])
        yield* fake.emit(bot.id, done("passed"))
        yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")

        const again = yield* send(owner.id, chat.id, "again")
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
        // No approval was created; the Bot says it was allowed by the rule, in the thread.
        expect(yield* approvals.pending(owner.id)).toEqual([])
        const steps = (yield* thread(owner, again.id)).replies.filter((m) => m.kind === "bot-step")
        expect(steps.map((m) => m.body)).toEqual(["Allowed by your rule\n pnpm test\n"])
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
      const reply = (yield* everything(owner, chat.id)).find((m) => m.kind === "bot-reply")!
      expect(reply).toMatchObject({ body: "Understood, I didn't delete anything.", streaming: false })
      expect((yield* everything(owner, chat.id)).find((m) => m.kind === "approval")!.body).toBe("Denied")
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
      expect((yield* everything(owner, chat.id)).find((m) => m.kind === "approval")!.body).toBe("Expired")
      const reply = (yield* everything(owner, chat.id)).find((m) => m.kind === "bot-reply")!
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
      // The state is saved before the Finalize effect writes the reply, so wait for that too.
      yield* waitFor(
        everything(owner, chat.id).pipe(Effect.map((ms) => ms.find((m) => m.kind === "bot-reply"))),
        (m) => m?.streaming === false,
      )
      const reply = (yield* everything(owner, chat.id)).find((m) => m.kind === "bot-reply")!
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
      const reply = (yield* everything(owner, chat.id)).find((m) => m.kind === "bot-reply")!
      expect(reply).toMatchObject({ body: "Working on\n\nStopped.", streaming: false })
      expect(yield* botStatus(bot.id)).toEqual({ state: "idle", detail: null })
      yield* fake.emit(bot.id, text("late text"))
      yield* settle(bot.id)
      expect((yield* everything(owner, chat.id)).find((m) => m.kind === "bot-reply")!.body).toBe(
        "Working on\n\nStopped.",
      )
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
      expect(promptBody(back.starts()[0]!.text)).toBe("ann: are you there?")
      expect((yield* botStatus(bot.id)).state).toBe("working")
      yield* back.emit(bot.id, done("yes"))
      yield* until(
        () => back.starts().length,
        (n) => n === 2,
      )
      expect(promptBody(back.starts()[1]!.text)).toBe("ann: hello?")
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
        const first = yield* send(owner.id, chat.id, "start something")
        yield* until(
          () => fake.starts().length,
          (n) => n === 1,
        )
        yield* fake.emit(bot.id, text("Starting"))
        yield* threadKnown(bot.id)
        yield* fake.drop
        yield* waitFor(turnStates(bot.id), (s) => s.join() === "interrupted")
        const reply = (yield* everything(owner, chat.id)).find((m) => m.kind === "bot-reply")!
        expect(reply).toMatchObject({ body: "Starting\n\nInterrupted: your computer went offline.", streaming: false })
        expect((yield* botStatus(bot.id)).state).toBe("off")
        const back = yield* fakeConnector(connectorId)
        yield* send(owner.id, chat.id, "try again", { threadRootId: first.id })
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
      const doIt = yield* send(owner.id, chat.id, "do it")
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
      expect({ ...back.starts()[0]!, text: promptBody(back.starts()[0]!.text) }).toMatchObject({
        turnId: fake.starts()[0]!.turnId,
        text: "ann: do it",
        t3ThreadId: null,
      })
      yield* back.emit(bot.id, done("done"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      const replies = (yield* everything(owner, chat.id)).filter((m) => m.kind === "bot-reply")
      expect(replies).toHaveLength(1)
      expect(replies[0]).toMatchObject({ body: "done", streaming: false, threadRootId: doIt.id })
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
      expect((yield* everything(owner, chat.id)).find((m) => m.kind === "bot-reply")!.body).toBe("ok")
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
      const busy = (yield* everything(owner, chat.id)).filter((m) => m.kind === "system")
      expect(busy.map((m) => m.body)).toEqual(Array(3).fill("Pony is busy; try again later"))
      expect(busy[0]!).toMatchObject({ authorId: bot.id, threadRootId: trigger.id })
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
        runtimeMode: "auto",
        model: null,
      })
      const chat = yield* bots.openChat(owner.id, bot.id)
      const sql = yield* SqlClient.SqlClient
      for (let i = 0; i < MAX_QUEUE + 10; i++)
        yield* sql`INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, state, connector_id, started_at)
                   SELECT ${`t_${String(i).padStart(3, "0")}`}, ${bot.id}, ${chat.id}, 'm_x', 'queued', connector_id, ${i}
                   FROM bots WHERE id = ${bot.id}`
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
      expect(promptBody(back.starts()[0]!.text)).toBe("ann: the real one")
      yield* back.emit(bot.id, done("ok"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "stopped,completed")
      expect((yield* everything(owner, chat.id)).filter((m) => m.kind === "bot-reply")).toHaveLength(1)
    }),
  )

  it.effect("Always allow sends accept for the pending request and the same turn keeps running", () =>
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
        decision: "accept",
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
      const { group, room } = yield* groups.create(owner.id, "Team", "general", [])
      yield* groups.addBot(owner.id, group.id, bot.id)
      const handle = (yield* (yield* BotService).load(bot.id))!.handle
      yield* send(owner.id, room.conversationId, `@${handle} hi`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, text("working"))
      yield* (yield* as(owner.id))["bots.delete"]({ botId: bot.id })
      const reply = (yield* everything(owner, room.conversationId)).find((m) => m.authorId === String(bot.id))
      expect(reply).toMatchObject({ body: "working\n\nStopped: the Bot was deleted.", streaming: false })
    }),
  )

  it.effect("a rule is found among more than 500 rules", () =>
    Effect.gen(function* () {
      const { owner, bot } = yield* botWorld()
      const approvals = yield* ApprovalService
      for (let i = 0; i < 501; i++) yield* approvals.addRule(bot.id, "command", `cmd ${i}`, "exact", owner.id)
      expect(yield* allowed(approvals, bot.id, "command", "cmd 500")).toBe(true)
      expect(yield* allowed(approvals, bot.id, "command", "cmd 0")).toBe(true)
      expect(yield* allowed(approvals, bot.id, "command", "cmd 501")).toBe(false)
    }),
  )

  it.effect(
    "a rule matches the same tool and the exact trimmed request, nothing longer, shorter or of another tool",
    () =>
      Effect.gen(function* () {
        const { owner, bot } = yield* botWorld()
        const approvals = yield* ApprovalService
        const approved = `git commit -m "${"fix the thing ".repeat(8)}"`
        yield* approvals.addRule(bot.id, "command", approved, "exact", owner.id)
        expect(yield* allowed(approvals, bot.id, "command", `  ${approved} `)).toBe(true)
        expect(yield* allowed(approvals, bot.id, "command", `${approved} --amend`)).toBe(false)
        expect(yield* allowed(approvals, bot.id, "command", "git commit")).toBe(false)
        expect(yield* allowed(approvals, bot.id, "command", "git push --force origin main")).toBe(false)
        expect(yield* allowed(approvals, bot.id, "file-change", approved)).toBe(false)
        yield* approvals.addRule(bot.id, "command", 'grep "a  b" f', "exact", owner.id)
        expect(yield* allowed(approvals, bot.id, "command", 'grep "a b" f')).toBe(false)
      }),
  )

  it.effect("a rule for one command does not allow the same words split by a newline", () =>
    Effect.gen(function* () {
      const { owner, bot } = yield* botWorld()
      const approvals = yield* ApprovalService
      yield* approvals.addRule(bot.id, "command", "echo hi rm -rf ~", "exact", owner.id)
      expect(yield* allowed(approvals, bot.id, "command", "  echo hi rm -rf ~\n")).toBe(true)
      expect(yield* allowed(approvals, bot.id, "command", "echo hi\nrm -rf ~")).toBe(false)
    }),
  )
})

/** As an older connector reports it: no whole command. */
const allowed = (approvals: ApprovalService["Service"], botId: BotId, tool: string, summary: string) =>
  approvals.isAllowed(botId, { tool, summary, command: null }, false)

const questions: Array<Question> = [
  {
    id: "db",
    header: "Database",
    question: "Which database?\nPick one",
    options: [
      { label: "Postgres", description: "", value: null },
      { label: "SQLite", description: "", value: "sqlite" },
    ],
    multiSelect: false,
    allowCustomAnswer: false,
  },
  {
    id: "extras",
    header: "Extras",
    question: "Which extras?",
    options: [
      { label: "Auth", description: "", value: null },
      { label: "Cron", description: "", value: null },
    ],
    multiSelect: true,
    allowCustomAnswer: false,
  },
  {
    id: "name",
    header: "Name",
    question: "Name it",
    options: [],
    multiSelect: false,
    allowCustomAnswer: true,
  },
]
const good: Answers = { db: "sqlite", extras: ["Auth", "Cron"], name: "anything at all" }
const asked =
  (n: number) =>
  (turnId: TurnId): TurnEvent => ({ _tag: "QuestionAsked", turnId, requestId: req(n), questions })

/** A running turn that asked the questions; returns the pending question approval. */
const questionWorld = () =>
  Effect.gen(function* () {
    const w = yield* roomWorld()
    yield* send(w.owner.id, w.cid, `@${w.bot.handle} set it up`)
    yield* until(
      () => w.fake.starts().length,
      (n) => n === 1,
    )
    yield* w.fake.emit(w.bot.id, asked(1))
    const [approval] = yield* waitFor((yield* ApprovalService).pending(w.owner.id), (p) => p.length === 1)
    return { ...w, approval: approval! }
  })

it.layer(TestApp, { timeout: 120_000 })("Bot questions and to-dos", (it) => {
  it.effect("QuestionAsked stores a question approval with a pending card; decide on it is refused", () =>
    Effect.gen(function* () {
      const { owner, bot, cid, fake, approval } = yield* questionWorld()
      expect(approval).toMatchObject({
        botId: bot.id,
        tool: "question",
        summary: "Which database? Pick one",
        detail: null,
        questions,
        answers: null,
        state: "pending",
        t3RequestId: "req-1",
      })
      expect(yield* botStatus(bot.id)).toEqual({ state: "needs-you", detail: null })
      expect(yield* turnStates(bot.id)).toEqual(["awaiting-approval"])
      expect((yield* everything(owner, cid)).find((m) => m.kind === "approval")).toMatchObject({
        ref: approval.id,
        body: "Asks a question",
      })
      const error = yield* Effect.flip(
        (yield* as(owner.id))["approvals.decide"]({ approvalId: approval.id, decision: "allow-once" }),
      )
      expect(error._tag).toBe("Invalid")
      expect(fake.commands.some((c) => c._tag === "Respond")).toBe(false)
      expect((yield* (yield* ApprovalService).get(owner.id, approval.id)).state).toBe("pending")
    }),
  )

  it.effect("the owner answers: the connector gets the exact Answer, the card says Answered", () =>
    Effect.gen(function* () {
      const { owner, bot, cid, fake, approval } = yield* questionWorld()
      const seen = yield* listen(owner.id)
      const done = yield* (yield* as(owner.id))["approvals.answer"]({ approvalId: approval.id, answers: good })
      expect(done).toMatchObject({ state: "allowed", decidedBy: owner.id, answers: good })
      expect(fake.commands.find((c) => c._tag === "Answer")).toMatchObject({
        _tag: "Answer",
        t3ThreadId: "t3-thread-1",
        requestId: "req-1",
        answers: good,
      })
      expect((yield* everything(owner, cid)).find((m) => m.kind === "approval")!.body).toBe("Answered")
      expect(yield* botStatus(bot.id)).toEqual({ state: "working", detail: null })
      yield* flush
      expect(seen.some((e) => e._tag === "ApprovalUpserted" && e.approval.state === "allowed")).toBe(true)
    }),
  )

  it.effect("who may not answer: another member, a stranger", () =>
    Effect.gen(function* () {
      const { ben, fake, approval } = yield* questionWorld()
      const mallory = yield* person("mallory")
      for (const who of [ben, mallory]) {
        const error = yield* Effect.flip(
          (yield* as(who.id))["approvals.answer"]({ approvalId: approval.id, answers: good }),
        )
        expect(error._tag).toBe("Forbidden")
      }
      expect(fake.commands.some((c) => c._tag === "Answer")).toBe(false)
      expect((yield* (yield* ApprovalService).find(approval.id))!.approval.state).toBe("pending")
    }),
  )

  it.effect("an answered, expired or unknown question can't be answered; a plain approval has no questions", () =>
    Effect.gen(function* () {
      const { owner, bot, fake, approval } = yield* questionWorld()
      const h = yield* as(owner.id)
      yield* h["approvals.answer"]({ approvalId: approval.id, answers: good })
      expect((yield* Effect.flip(h["approvals.answer"]({ approvalId: approval.id, answers: good })))._tag).toBe(
        "Conflict",
      )
      expect(fake.commands.filter((c) => c._tag === "Answer")).toHaveLength(1)
      expect((yield* Effect.flip(h["approvals.answer"]({ approvalId: "a_nope" as never, answers: good })))._tag).toBe(
        "NotFound",
      )
      // A second question, left open when the turn fails, expires and can't be answered.
      yield* fake.emit(bot.id, (turnId) => ({ ...asked(2)(turnId) }))
      const [second] = yield* waitFor((yield* ApprovalService).pending(owner.id), (p) => p.length === 1)
      yield* fake.emit(bot.id, (turnId) => ({ _tag: "Failed", turnId, reason: "T3 crashed" }))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "failed")
      expect((yield* (yield* ApprovalService).get(owner.id, second!.id)).state).toBe("expired")
      expect((yield* Effect.flip(h["approvals.answer"]({ approvalId: second!.id, answers: good })))._tag).toBe(
        "Conflict",
      )
    }),
  )

  it.effect("a plain approval can't be answered", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      yield* send(owner.id, chat.id, "go")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, ask(1, "ls"))
      const [plain] = yield* waitFor((yield* ApprovalService).pending(owner.id), (p) => p.length === 1)
      const error = yield* Effect.flip(
        (yield* as(owner.id))["approvals.answer"]({ approvalId: plain!.id, answers: { x: "y" } }),
      )
      expect(error._tag).toBe("Invalid")
      expect(fake.commands.some((c) => c._tag === "Answer")).toBe(false)
    }),
  )

  it.effect("bad answers are refused and nothing is sent", () =>
    Effect.gen(function* () {
      const { owner, fake, approval } = yield* questionWorld()
      const h = yield* as(owner.id)
      const bad: Array<[string, Answers]> = [
        ["unknown question id", { ...good, nope: "x" }],
        ["missing answer", { db: "sqlite", extras: ["Auth"] }],
        ["option not in the list", { ...good, db: "mysql" }],
        ["option label when a value exists", { ...good, db: "SQLite" }],
        ["multi option not in the list", { ...good, extras: ["Auth", "Dance"] }],
        ["array for single-select", { ...good, db: ["sqlite"] }],
        ["string for multi-select", { ...good, extras: "Auth" }],
        ["empty multi-select", { ...good, extras: [] }],
        ["empty free text", { ...good, name: "" }],
      ]
      for (const [why, answers] of bad) {
        const error = yield* Effect.flip(h["approvals.answer"]({ approvalId: approval.id, answers }))
        expect([why, error._tag]).toEqual([why, "Invalid"])
      }
      expect(fake.commands.some((c) => c._tag === "Answer")).toBe(false)
      expect((yield* (yield* ApprovalService).get(owner.id, approval.id)).state).toBe("pending")
    }),
  )

  it.effect("two answers at once: exactly one wins and one Answer goes out", () =>
    Effect.gen(function* () {
      const { owner, fake, approval } = yield* questionWorld()
      const h = yield* as(owner.id)
      const results = yield* Effect.all(
        Array.from({ length: 4 }, () => Effect.exit(h["approvals.answer"]({ approvalId: approval.id, answers: good }))),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
      expect(fake.commands.filter((c) => c._tag === "Answer")).toHaveLength(1)
    }),
  )

  it.effect("Todos reach the conversation's members, are not stored, and others' don't", () =>
    Effect.gen(function* () {
      const { owner, ben, bot, cid, fake } = yield* roomWorld().pipe(
        Effect.tap((w) => send(w.owner.id, w.cid, `@${w.bot.handle} plan`)),
      )
      const outsider = yield* person("zed")
      const seenOwner = yield* listen(owner.id)
      const seenBen = yield* listen(ben.id)
      const seenZed = yield* listen(outsider.id)
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      const items = [
        { text: "Write tests", status: "completed" as const },
        { text: "Fix it", status: "running" as const },
      ]
      yield* fake.emit(bot.id, (turnId) => ({ _tag: "Todos", turnId, items }))
      yield* settle(bot.id)
      const reply = (yield* everything(owner, cid)).find((m) => m.kind === "bot-reply")!
      for (const seen of [seenOwner, seenBen])
        expect(seen.filter((e) => e._tag === "BotTodos")).toEqual([
          { _tag: "BotTodos", botId: bot.id, turnId: fake.starts()[0]!.turnId, replyMessageId: reply.id, items },
        ])
      expect(seenZed.some((e) => e._tag === "BotTodos")).toBe(false)
    }),
  )

  it.effect("the flow's shared pins are standing context in every turn: main flow, thread, bot chat", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const { owner, ben, bot, cid, chat, fake } = yield* roomWorld()
      const rule = yield* send(ben.id, cid, "deploys freeze on Fridays")
      yield* send(ben.id, cid, "just chatting")
      yield* pins.pin(owner.id, rule.id, true, true, false)

      // A mention in the main flow starts a thread, but it answers the main flow: its pins ride along.
      const ask = yield* send(owner.id, cid, `@${bot.handle} can we deploy?`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(promptBody(fake.starts()[0]!.text)).toBe(
        `Pinned messages:\nben: deploys freeze on Fridays\n\nben: deploys freeze on Fridays\nben: just chatting\n\nann: @${bot.handle} can we deploy?`,
      )
      yield* fake.emit(bot.id, done("no"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")

      // A reply in that thread: the thread's own pins (none yet), not the main flow's.
      const inThread = yield* send(owner.id, cid, `@${bot.handle} and Monday?`, { threadRootId: ask.id })
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(fake.starts()[1]!.text).not.toContain("Pinned messages")
      yield* fake.emit(bot.id, done("yes"))
      yield* waitFor(turnStates(bot.id), (s) => s.length === 2 && s.every((x) => x === "completed"))
      yield* pins.pin(owner.id, inThread.id, true, true, false)
      yield* send(owner.id, cid, `@${bot.handle} once more?`, { threadRootId: ask.id })
      yield* until(
        () => fake.starts().length,
        (n) => n === 3,
      )
      expect(fake.starts()[2]!.text).toContain(`Pinned messages:\nann: @${bot.handle} and Monday?`)
      expect(fake.starts()[2]!.text).not.toContain("freeze")
      yield* fake.emit(bot.id, done("sure"))
      yield* waitFor(turnStates(bot.id), (s) => s.length === 3 && s.every((x) => x === "completed"))

      // A bot chat sends just the message, with its pins ahead of it. Only shared pins count.
      const note = yield* send(owner.id, chat.id, "always answer in French")
      yield* until(
        () => fake.starts().length,
        (n) => n === 4,
      )
      expect(promptBody(fake.starts()[3]!.text)).toBe("ann: always answer in French")
      yield* fake.emit(bot.id, done("d'accord"))
      yield* waitFor(turnStates(bot.id), (s) => s.length === 4 && s.every((x) => x === "completed"))
      yield* pins.pin(owner.id, note.id, true, true, false)
      yield* send(owner.id, chat.id, "hello")
      yield* until(
        () => fake.starts().length,
        (n) => n === 5,
      )
      expect(promptBody(fake.starts()[4]!.text)).toBe("Pinned messages:\nann: always answer in French\n\nann: hello")
    }),
  )
})
