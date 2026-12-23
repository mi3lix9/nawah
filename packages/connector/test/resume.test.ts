import { describe, expect, it } from "@effect/vitest"
import type { CommandResult, ConnectorCommand, TurnEvent } from "@nawah/contracts"
import { Effect, Exit, Fiber, Scope } from "effect"
import { makeRunner, type NawahSink, type Turns } from "../src/runner.ts"
import { T3Client } from "../src/t3/T3Client.ts"
import { FakeT3State, freePort, launch, PROJECT, T3_TOKEN, t3Server } from "./fakes.ts"

// A server or connector restart while a turn waits for an Approval (specs/v0/SPEC.md §8.3).

const until = (what: string, check: () => boolean) =>
  Effect.gen(function* () {
    while (!check()) yield* Effect.sleep("20 millis")
  }).pipe(Effect.timeoutOrElse({ duration: "4 seconds", orElse: () => Effect.die(`timed out waiting for ${what}`) }))

const command = (c: object) => c as unknown as ConnectorCommand
const startTurn = command({
  _tag: "StartTurn",
  commandId: "c_start",
  turnId: "t_1",
  projectId: PROJECT.id,
  t3ThreadId: null,
  title: "x",
  text: "hi",
  runtimeMode: "approval-required",
  model: null,
})

/** One Nawah session of a connector whose process remembers `turns`; closing it is a dropped socket. */
const connect = (port: number, turns: Turns) =>
  Effect.gen(function* () {
    const scope = yield* Scope.fork(yield* Effect.scope)
    const runner = yield* makeRunner(turns).pipe(
      Effect.provide(T3Client.layer({ url: `http://127.0.0.1:${port}`, token: T3_TOKEN })),
      Scope.provide(scope),
    )
    const results: Array<CommandResult> = []
    const events: Array<TurnEvent> = []
    const sink: NawahSink = {
      result: (r) => Effect.sync(() => void results.push(r)),
      turnEvent: (e) => Effect.sync(() => void events.push(e)),
    }
    return {
      results,
      events,
      tags: () => events.map((e) => e._tag),
      run: (c: ConnectorCommand) => runner.handle(c, sink),
      drop: Scope.close(scope, Exit.void),
    }
  })

const approval = (requestId: string, over: object = {}) => ({
  id: `item-${requestId}`,
  runId: "run-1",
  type: "approval_request",
  status: "waiting",
  requestId,
  requestKind: "command",
  prompt: `rm ${requestId}`,
  ...over,
})

const world = Effect.gen(function* () {
  const t3 = new FakeT3State()
  const port = freePort()
  const t3Scope = yield* launch(t3Server(t3, port))
  yield* Effect.addFinalizer(() => Scope.close(t3Scope, Exit.void))
  const turns: Turns = new Map()
  const first = yield* connect(port, turns)
  yield* first.run(startTurn)
  const { t3ThreadId: threadId, t3MessageId } = first.results[0]!
  const run = (status: string) => t3.emit(threadId!, "run.updated", { id: "run-1", userMessageId: t3MessageId, status })
  run("running")
  t3.emit(threadId!, "message.updated", { id: "m-1", runId: "run-1", role: "assistant", text: "Looking" })
  t3.emit(threadId!, "turn-item.updated", {
    id: "cmd-1",
    runId: "run-1",
    type: "command_execution",
    status: "completed",
    input: "ls",
  })
  t3.emit(threadId!, "turn-item.updated", approval("req-1"))
  yield* until("the approval", () => first.tags().includes("ApprovalRequested"))
  return {
    t3,
    port,
    turns,
    first,
    threadId: threadId!,
    run,
    resume: command({ _tag: "ResumeTurn", commandId: "c_resume", turnId: "t_1", t3ThreadId: threadId, t3MessageId }),
  }
})

describe("ResumeTurn", () => {
  for (const [what, restarted] of [
    ["the server restarted: this process remembers the turn", false],
    ["the connector restarted: it knows nothing of the turn", true],
  ] as const)
    it.live(what, () =>
      Effect.scoped(
        Effect.gen(function* () {
          const w = yield* world
          yield* w.first.drop
          const next = yield* connect(w.port, restarted ? new Map() : w.turns)
          yield* next.run(w.resume)
          expect(next.results).toEqual([{ commandId: "c_resume", ok: true, error: null, openRequests: ["req-1"] }])
          // The open request is asked again, so the server has its whole text; what it showed already is not.
          yield* until("the approval again", () => next.tags().includes("ApprovalRequested"))
          expect(next.events.find((e) => e._tag === "ApprovalRequested")).toMatchObject({
            requestId: "req-1",
            text: "rm req-1",
          })
          expect(next.tags()).not.toContain("Step")
          // The turn goes on to its end, and nothing was sent to T3 a second time.
          w.t3.emit(w.threadId, "turn-item.updated", approval("req-1", { status: "completed" }))
          w.t3.emit(w.threadId, "turn-item.updated", {
            id: "cmd-2",
            runId: "run-1",
            type: "command_execution",
            status: "completed",
            input: "pwd",
          })
          w.run("completed")
          yield* until("the end", () => next.tags().includes("Completed"))
          expect(next.events.filter((e) => e._tag === "Step")).toMatchObject([{ step: { title: "pwd" } }])
          expect(next.events.at(-1)).toMatchObject({ _tag: "Completed", text: "Looking" })
          expect(w.t3.of("message.dispatch", w.threadId)).toHaveLength(1)
        }),
      ),
    )

  it.live("says which requests are no longer open: answered in T3, or asked by another turn", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const w = yield* world
        yield* w.first.drop
        w.t3.emit(w.threadId, "turn-item.updated", approval("req-1", { status: "completed" }))
        w.t3.emit(w.threadId, "turn-item.updated", approval("req-2"))
        w.t3.emit(w.threadId, "turn-item.updated", approval("req-other", { runId: "run-9" }))
        const next = yield* connect(w.port, new Map())
        yield* next.run(w.resume)
        expect(next.results[0]?.openRequests).toEqual(["req-2"])
        yield* until("the new approval", () => next.tags().includes("ApprovalRequested"))
        expect(next.events.filter((e) => e._tag === "ApprovalRequested")).toMatchObject([{ requestId: "req-2" }])
      }),
    ),
  )

  it.live("a turn that ended while away has no open request, and its end is reported", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const w = yield* world
        yield* w.first.drop
        w.run("cancelled")
        const next = yield* connect(w.port, new Map())
        yield* next.run(w.resume)
        expect(next.results[0]?.openRequests).toEqual([])
        yield* until("the end", () => next.tags().includes("Stopped"))
      }),
    ),
  )

  it.live("a turn T3 doesn't have is refused, and nothing is started", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const w = yield* world
        const sent = w.t3.commands.length
        const next = yield* connect(w.port, new Map())
        yield* next.run(command({ ...w.resume, t3MessageId: "another" }))
        expect(next.results).toMatchObject([{ commandId: "c_resume", ok: false }])
        expect(w.t3.commands).toHaveLength(sent)
      }),
    ),
  )

  it.live("resumed twice in one session, each event still goes out once", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const w = yield* world
        const fibers = [yield* Effect.forkChild(w.first.run(w.resume)), yield* Effect.forkChild(w.first.run(w.resume))]
        yield* Effect.forEach(fibers, Fiber.join)
        w.run("completed")
        yield* until("the end", () => w.first.tags().includes("Completed"))
        yield* Effect.sleep("100 millis")
        expect(w.first.tags().filter((t) => t === "Completed")).toHaveLength(1)
      }),
    ),
  )
})
