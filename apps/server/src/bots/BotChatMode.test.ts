import { it } from "@effect/vitest"
import type { TurnEvent, TurnId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { as, botWorld, history, thread, turnStates, until, waitFor } from "../../test/bots.ts"
import { person, send, TestApp } from "../../test/support.ts"

const done =
  (t: string) =>
  (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text: t })
const step = (turnId: TurnId): TurnEvent => ({
  _tag: "Step",
  turnId,
  step: { kind: "command", title: "Ran tests", detail: null },
})
const tagOf = <A, E extends { _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.flip(self).pipe(Effect.map((e) => e._tag))

const single = { runtimeMode: "auto", model: null, chatMode: "single" } as const

/** Starts the Bot's next turn and completes it. */
const answer = (w: Effect.Success<ReturnType<typeof botWorld>>, n: number, text: string) =>
  Effect.gen(function* () {
    yield* until(
      () => w.fake.starts().length,
      (k) => k === n,
    )
    yield* w.fake.emit(w.bot.id, done(text))
    yield* waitFor(turnStates(w.bot.id), (s) => s.length === n && s.every((x) => x === "completed"))
  })

it.layer(TestApp, { timeout: 120_000 })("Bot chat mode", (it) => {
  it.effect("new Bots run in threads; a Bot can be made single", () =>
    Effect.gen(function* () {
      const threads = yield* botWorld()
      expect(threads.bot.chatMode).toBe("threads")
      const one = yield* botWorld("mention", single)
      expect(one.bot.chatMode).toBe("single")
    }),
  )

  it.effect("single: replies and steps stay in the main flow, and every turn reuses the chat's one T3 thread", () =>
    Effect.gen(function* () {
      const w = yield* botWorld("mention", single)
      const first = yield* send(w.owner.id, w.chat.id, "hi")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      yield* w.fake.emit(w.bot.id, step)
      yield* w.fake.emit(w.bot.id, done("hello"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")
      const again = yield* send(w.owner.id, w.chat.id, "again")
      yield* answer(w, 2, "still here")

      const [a, b] = w.fake.starts()
      expect(a).toMatchObject({ t3ThreadId: null, titleSeed: "hi" })
      expect(b).toMatchObject({ t3ThreadId: "t3-thread-1" })
      expect(b).not.toHaveProperty("titleSeed")
      const flow = yield* history(w.owner, w.chat.id)
      expect(flow.map((m) => [m.kind, m.body, m.threadRootId])).toEqual([
        ["text", "hi", null],
        ["bot-reply", "hello", null],
        ["bot-step", "Ran tests", null],
        ["text", "again", null],
        ["bot-reply", "still here", null],
      ])
      // Each reply in the flow quotes the message it answers.
      expect(flow.filter((m) => m.kind === "bot-reply").map((m) => m.replyTo?.id)).toEqual([first.id, again.id])
      // No thread was made.
      expect(flow.find((m) => m.id === first.id)?.replyCount).toBe(0)
    }),
  )

  it.effect(
    "New conversation: a divider in the flow, and the next turn gets a new T3 thread that the next reuses",
    () =>
      Effect.gen(function* () {
        const w = yield* botWorld("mention", single)
        const sql = yield* SqlClient.SqlClient
        yield* send(w.owner.id, w.chat.id, "one")
        yield* answer(w, 1, "a")
        yield* (yield* as(w.owner.id))["bots.newConversation"]({ conversationId: w.chat.id })
        const [row] = yield* sql<{
          t3: string | null
        }>`SELECT bot_t3_thread_id AS t3 FROM conversations WHERE id = ${w.chat.id}`
        expect(row?.t3).toBeNull()
        yield* send(w.owner.id, w.chat.id, "two")
        yield* answer(w, 2, "b")
        yield* send(w.owner.id, w.chat.id, "three")
        yield* answer(w, 3, "c")
        expect(w.fake.starts().map((s) => s.t3ThreadId)).toEqual([null, null, "t3-thread-2"])
        const divider = (yield* history(w.owner, w.chat.id)).find((m) => m.kind === "system")
        expect(divider).toMatchObject({ ref: "new-conversation", body: "New conversation", threadRootId: null })
      }),
  )

  it.effect("deny: only the owner starts a new conversation, never while a turn waits or runs there", () =>
    Effect.gen(function* () {
      const w = yield* botWorld("mention", single)
      const ben = yield* person("ben")
      const reset = (who: typeof ben) =>
        Effect.flatMap(as(who.id), (rpc) => rpc["bots.newConversation"]({ conversationId: w.chat.id }))
      expect(yield* tagOf(reset(ben))).toBe("Forbidden")
      yield* send(w.owner.id, w.chat.id, "long job")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      expect(yield* tagOf(reset(w.owner))).toBe("Invalid")
      yield* w.fake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")
      yield* reset(w.owner)
      // A person's own 1:1 chat is not a bot-chat.
      const other = yield* botWorld("mention", single)
      expect(
        yield* tagOf(
          Effect.flatMap(as(w.owner.id), (rpc) => rpc["bots.newConversation"]({ conversationId: other.chat.id })),
        ),
      ).toBe("Forbidden")
    }),
  )

  it.effect("deny: a Bot in threads mode has no one conversation to start over", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const sql = yield* SqlClient.SqlClient
      const reset = Effect.flatMap(as(w.owner.id), (rpc) => rpc["bots.newConversation"]({ conversationId: w.chat.id }))
      expect(yield* tagOf(reset)).toBe("Invalid")
      const system = yield* sql`SELECT 1 FROM messages WHERE conversation_id = ${w.chat.id} AND kind = 'system'`
      expect(system).toHaveLength(0)
    }),
  )

  it.effect("deny: only the owner changes the mode; leaving it out keeps it", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const ben = yield* person("ben")
      const change = {
        botId: w.bot.id,
        displayName: "Pony",
        replyIn: "mention",
        runtimeMode: "auto",
        model: null,
      } as const
      expect(yield* tagOf(Effect.flatMap(as(ben.id), (r) => r["bots.update"]({ ...change, chatMode: "single" })))).toBe(
        "Forbidden",
      )
      const mine = yield* as(w.owner.id)
      expect((yield* mine["bots.update"]({ ...change, chatMode: "single" })).chatMode).toBe("single")
      expect((yield* mine["bots.update"](change)).chatMode).toBe("single")
    }),
  )

  it.effect("threads mode is unchanged: each top-level message is its own thread and T3 thread", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const a = yield* send(w.owner.id, w.chat.id, "first")
      yield* answer(w, 1, "x")
      const b = yield* send(w.owner.id, w.chat.id, "second")
      yield* answer(w, 2, "y")
      expect(w.fake.starts().map((s) => s.t3ThreadId)).toEqual([null, null])
      expect((yield* thread(w.owner, a.id)).replies.map((m) => m.body)).toEqual(["x"])
      expect((yield* thread(w.owner, b.id)).replies.map((m) => m.body)).toEqual(["y"])
    }),
  )

  it.effect("switching to single keeps old threads: a reply there goes to that thread and its T3 thread", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const old = yield* send(w.owner.id, w.chat.id, "task")
      yield* answer(w, 1, "x")
      yield* (yield* as(w.owner.id))["bots.update"]({
        botId: w.bot.id,
        displayName: "Pony",
        replyIn: "mention",
        runtimeMode: "auto",
        model: null,
        chatMode: "single",
      })
      yield* send(w.owner.id, w.chat.id, "more", { threadRootId: old.id })
      yield* answer(w, 2, "y")
      yield* send(w.owner.id, w.chat.id, "new talk")
      yield* answer(w, 3, "z")
      expect(w.fake.starts().map((s) => s.t3ThreadId)).toEqual([null, "t3-thread-1", null])
      expect((yield* thread(w.owner, old.id)).replies.map((m) => m.body)).toEqual(["x", "more", "y"])
      expect((yield* history(w.owner, w.chat.id)).at(-1)).toMatchObject({ body: "z", threadRootId: null })
    }),
  )
})
