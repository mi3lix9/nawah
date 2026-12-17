import { describe, expect, it } from "@effect/vitest"
import type { CommandResult, ConnectorCommand, TurnEvent } from "@nawah/contracts"
import { Duration, Effect, Exit, Scope } from "effect"
import { makeRunner, type NawahSink, type Turns } from "../src/runner.ts"
import { T3Client } from "../src/t3/T3Client.ts"
import { FakeT3State, freePort, launch, PROJECT, T3_TOKEN, t3Server } from "./fakes.ts"

const until = (what: string, check: () => boolean) =>
  Effect.gen(function* () {
    while (!check()) yield* Effect.sleep("20 millis")
  }).pipe(Effect.timeoutOrElse({ duration: "4 seconds", orElse: () => Effect.die(`timed out waiting for ${what}`) }))

const start = (commandId: string) =>
  ({
    _tag: "StartTurn",
    commandId,
    turnId: "t_1",
    projectId: PROJECT.id,
    t3ThreadId: null,
    title: "x",
    text: "hi",
  }) as unknown as ConnectorCommand

/** A Nawah session: records what got through; `refuse` decides which events the socket fails to deliver. */
const session = (refuse: (e: TurnEvent) => boolean = () => false) => {
  const results: Array<CommandResult> = []
  const delivered: Array<TurnEvent> = []
  const tried: Array<TurnEvent> = []
  let dead = false
  const sink: NawahSink = {
    result: (r) => Effect.sync(() => void results.push(r)),
    turnEvent: (e) =>
      Effect.suspend(() => {
        tried.push(e)
        // Once the socket is gone, nothing more gets through.
        dead ||= refuse(e)
        return dead ? Effect.fail("socket gone") : Effect.sync(() => void delivered.push(e))
      }),
  }
  return { sink, results, delivered, tried }
}

describe("runner", () => {
  it.live(
    "a new T3 thread gets a placeholder title; the titleSeed goes with any message that carries one, reused thread or not",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const t3 = new FakeT3State()
          const port = freePort()
          const t3Scope = yield* launch(t3Server(t3, port))
          yield* Effect.addFinalizer(() => Scope.close(t3Scope, Exit.void))
          const layer = T3Client.layer({ url: `http://127.0.0.1:${port}`, token: T3_TOKEN })
          const runner = yield* makeRunner().pipe(Effect.provide(layer))
          const s = session()
          const seeded = { ...(start("c1") as object), title: "Nawah · #general", titleSeed: "deploy failed" }
          yield* runner.handle(seeded as unknown as ConnectorCommand, s.sink)
          const threadId = s.results[0]?.t3ThreadId as string
          expect(t3.of("thread.create", threadId)[0]).toMatchObject({ title: "Nawah · #general thread 1" })
          expect(t3.of("message.dispatch", threadId)[0]).toMatchObject({ titleSeed: "deploy failed" })

          const again = { ...seeded, commandId: "c2", turnId: "t_2", t3ThreadId: threadId }
          yield* runner.handle(again as unknown as ConnectorCommand, s.sink)
          expect(t3.of("message.dispatch", threadId)[1]).toMatchObject({ titleSeed: "deploy failed" })

          const { titleSeed: _, ...bare } = again
          yield* runner.handle({ ...bare, commandId: "c3", turnId: "t_3" } as unknown as ConnectorCommand, s.sink)
          expect(t3.of("message.dispatch", threadId)[2]).not.toHaveProperty("titleSeed")
        }),
      ),
  )

  it.live("T3's generated title reaches Nawah as ThreadTitled", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const t3 = new FakeT3State()
        const port = freePort()
        const t3Scope = yield* launch(t3Server(t3, port))
        yield* Effect.addFinalizer(() => Scope.close(t3Scope, Exit.void))
        const layer = T3Client.layer({ url: `http://127.0.0.1:${port}`, token: T3_TOKEN })
        const runner = yield* makeRunner().pipe(Effect.provide(layer))
        const s = session()
        yield* runner.handle(start("c1"), s.sink)
        const threadId = s.results[0]?.t3ThreadId as string
        t3.emit(threadId, "thread.metadata-updated", { id: threadId, title: "Nawah · x thread 1" })
        t3.emit(threadId, "thread.metadata-updated", { id: threadId, title: "Fix the deploy" })
        yield* until("ThreadTitled", () => s.delivered.some((e) => e._tag === "ThreadTitled"))
        expect(s.delivered.filter((e) => e._tag === "ThreadTitled")).toEqual([
          { _tag: "ThreadTitled", turnId: "t_1", title: "Fix the deploy" },
        ])
      }),
    ),
  )

  /** A turn that completes at once; the title is generated afterwards. `watch` is how long the runner keeps listening. */
  const lateTitle = (
    watch: Duration.Input,
    after: (t3: FakeT3State, threadId: string, s: ReturnType<typeof session>) => Effect.Effect<void>,
  ) =>
    Effect.scoped(
      Effect.gen(function* () {
        const t3 = new FakeT3State()
        const port = freePort()
        const t3Scope = yield* launch(t3Server(t3, port))
        yield* Effect.addFinalizer(() => Scope.close(t3Scope, Exit.void))
        const layer = T3Client.layer({ url: `http://127.0.0.1:${port}`, token: T3_TOKEN })
        const runScope = yield* Scope.make()
        const runner = yield* makeRunner(new Map(), watch).pipe(Effect.provide(layer), Scope.provide(runScope))
        const s = session()
        yield* runner.handle(start("c1"), s.sink)
        const threadId = s.results[0]?.t3ThreadId as string
        const sent = t3.of("message.dispatch", threadId)[0]
        const messageId = sent && "messageId" in sent ? sent.messageId : ""
        t3.emit(threadId, "thread.metadata-updated", { id: threadId, title: "Nawah · x thread 1" })
        t3.emit(threadId, "run.updated", { id: "run-1", userMessageId: messageId, status: "completed" })
        yield* until("Completed", () => s.delivered.some((e) => e._tag === "Completed"))
        yield* after(t3, threadId, s)
        yield* Scope.close(runScope, Exit.void)
      }),
    )
  const titledEvents = (s: ReturnType<typeof session>) => s.delivered.filter((e) => e._tag === "ThreadTitled")

  it.live("a title T3 generates after the turn ended still reaches Nawah", () =>
    lateTitle("5 seconds", (t3, threadId, s) =>
      Effect.gen(function* () {
        t3.emit(threadId, "thread.metadata-updated", { id: threadId, title: "Fix the deploy" })
        yield* until("ThreadTitled", () => titledEvents(s).length === 1)
        expect(titledEvents(s)).toEqual([{ _tag: "ThreadTitled", turnId: "t_1", title: "Fix the deploy" }])
        expect(s.delivered.at(-1)?._tag).toBe("ThreadTitled")
      }),
    ),
  )

  it.live("the connector stops waiting for a title after the watch time", () =>
    lateTitle("300 millis", (t3, threadId, s) =>
      Effect.gen(function* () {
        yield* Effect.sleep("700 millis")
        t3.emit(threadId, "thread.metadata-updated", { id: threadId, title: "Too late" })
        yield* Effect.sleep("300 millis")
        expect(titledEvents(s)).toEqual([])
      }),
    ),
  )

  it.live("closing the connector's scope ends a title watch", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const t3 = new FakeT3State()
        const port = freePort()
        const t3Scope = yield* launch(t3Server(t3, port))
        yield* Effect.addFinalizer(() => Scope.close(t3Scope, Exit.void))
        const layer = T3Client.layer({ url: `http://127.0.0.1:${port}`, token: T3_TOKEN })
        const runScope = yield* Scope.make()
        const runner = yield* makeRunner(new Map(), "30 seconds").pipe(Effect.provide(layer), Scope.provide(runScope))
        const s = session()
        yield* runner.handle(start("c1"), s.sink)
        const threadId = s.results[0]?.t3ThreadId as string
        const sent = t3.of("message.dispatch", threadId)[0]
        const messageId = sent && "messageId" in sent ? sent.messageId : ""
        t3.emit(threadId, "run.updated", { id: "run-1", userMessageId: messageId, status: "completed" })
        yield* until("Completed", () => s.delivered.some((e) => e._tag === "Completed"))
        yield* Scope.close(runScope, Exit.void)
        yield* Effect.sleep("200 millis")
        t3.emit(threadId, "thread.metadata-updated", { id: threadId, title: "After shutdown" })
        yield* Effect.sleep("300 millis")
        expect(titledEvents(s)).toEqual([])
      }),
    ),
  )

  it.live(
    "an event Nawah never got goes out again when the turn is followed again",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const t3 = new FakeT3State()
          const port = freePort()
          const t3Scope = yield* launch(t3Server(t3, port))
          yield* Effect.addFinalizer(() => Scope.close(t3Scope, Exit.void))
          const turns: Turns = new Map()
          const layer = T3Client.layer({ url: `http://127.0.0.1:${port}`, token: T3_TOKEN })

          // First session: the socket dies just as Completed goes out.
          const one = session((e) => e._tag === "Completed")
          const scope1 = yield* Scope.make()
          const runner1 = yield* makeRunner(turns).pipe(Effect.provide(layer), Scope.provide(scope1))
          yield* runner1.handle(start("c1"), one.sink)
          const threadId = one.results[0]?.t3ThreadId as string
          const dispatched = t3.of("message.dispatch", threadId)[0]
          const messageId = dispatched && "messageId" in dispatched ? dispatched.messageId : ""
          t3.emit(threadId, "run.updated", { id: "run-1", userMessageId: messageId, status: "running" })
          t3.emit(threadId, "turn-item.updated", {
            id: "cmd-1",
            runId: "run-1",
            status: "running",
            type: "command_execution",
            input: "ls",
          })
          t3.emit(threadId, "message.updated", { id: "a1", runId: "run-1", role: "assistant", text: "pong" })
          t3.emit(threadId, "run.updated", { id: "run-1", userMessageId: messageId, status: "completed" })
          yield* until("Completed tried", () => one.tried.some((e) => e._tag === "Completed"))
          yield* Scope.close(scope1, Exit.void)

          // Nawah replays the StartTurn on the new socket: the lost Completed must arrive, the Step only once.
          const two = session()
          const runner2 = yield* makeRunner(turns).pipe(Effect.provide(layer))
          yield* runner2.handle(start("c2"), two.sink)
          yield* until("Completed delivered", () => two.delivered.some((e) => e._tag === "Completed"))
          expect(two.delivered.at(-1)).toEqual({ _tag: "Completed", turnId: "t_1", text: "pong" })
          expect([...one.delivered, ...two.delivered].filter((e) => e._tag === "Step")).toHaveLength(1)
          // Done: the turn keeps its ids for a replay, not its text.
          yield* until("done", () => turns.get("t_1")?.mapper === null)
          expect(turns.get("t_1")?.threadId).toBe(threadId)
        }),
      ),
    15_000,
  )
})
