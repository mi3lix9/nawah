import { describe, expect, it } from "@effect/vitest"
import { Effect, Exit, Fiber, Scope, Stream } from "effect"
import { T3Client, T3Error } from "../src/t3/T3Client.ts"
import { readSent, ThreadSendFailed, ThreadSendUnavailable, type ThreadSend } from "../src/t3/threadSend.ts"
import { FakeT3State, freePort, launch, PROJECT, startProxy, T3_TOKEN, t3Server } from "./fakes.ts"

/** A fake T3 behind a proxy, plus a client for it. `drop` cuts every connection and refuses new ones until `restore`. */
const harness = Effect.fnUntraced(function* (options: { token?: string; threadSend?: ThreadSend } = {}) {
  const state = new FakeT3State()
  const server = freePort()
  const scope = yield* launch(t3Server(state, server))
  const proxy = startProxy(server)
  yield* Effect.addFinalizer(() => Effect.sync(() => proxy.stop()).pipe(Effect.andThen(Scope.close(scope, Exit.void))))
  const t3 = yield* T3Client.pipe(
    Effect.provide(
      T3Client.layer({
        url: `http://127.0.0.1:${proxy.port}`,
        token: options.token ?? T3_TOKEN,
        threadSend: options.threadSend,
      }),
    ),
  )
  return {
    t3,
    state,
    drop: Effect.sync(() => {
      proxy.block(true)
      proxy.dropAll()
    }),
    restore: Effect.sync(() => proxy.block(false)),
  }
})

const run = (threadId: string, status: string, extra: Record<string, unknown> = {}) => ({
  id: "run-1",
  userMessageId: "ignored",
  status,
  ...extra,
})

describe("T3Client against a fake T3 server", () => {
  it.live("hideTagged turns T3's hiding on and adds the tag, keeping the others; twice changes nothing", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        state.hiddenThreadTags = ["mine"]
        expect(yield* t3.hideTagged("bot")).toBe(true)
        expect([state.hideTaggedThreads, state.hiddenThreadTags]).toEqual([true, ["mine", "bot"]])
        expect(yield* t3.hideTagged("bot")).toBe(false)
        expect(state.hiddenThreadTags).toEqual(["mine", "bot"])
        state.failSettings = true
        state.hideTaggedThreads = false
        expect((yield* Effect.flip(t3.hideTagged("bot"))).message).toContain("providers:manage")
      }),
    ),
  )

  it.live("lists projects from the shell snapshot", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3 } = yield* harness()
        expect(yield* t3.listProjects).toEqual([{ id: PROJECT.id, name: "Demo", path: "/tmp/demo" }])
      }),
    ),
  )

  it.live("creates a thread in approval-required mode with a model borrowed from the project's latest thread", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        const threadId = yield* t3.createThread(PROJECT.id, "Nawah · Ali", { mode: "approval-required" }, null)
        const [cmd] = state.commands
        expect(cmd).toMatchObject({
          type: "thread.create",
          threadId,
          projectId: PROJECT.id,
          title: "Nawah · Ali thread 1",
          modelSelection: { instanceId: "claudeAgent", model: "claude-test" },
          runtimeMode: "approval-required",
          branch: null,
          worktreePath: null,
        })
        expect(state.commands).toHaveLength(1)
      }),
    ),
  )

  it.live("says so when the project has no model to use, and sends nothing", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        state.shellModel = null
        const error = yield* Effect.flip(t3.createThread(PROJECT.id, "x", { mode: "approval-required" }, null))
        expect(error.message).toContain("no default model")
        expect(state.commands).toEqual([])
      }),
    ),
  )

  it.live("fails for a project T3 does not have", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3 } = yield* harness()
        expect(
          (yield* Effect.flip(t3.createThread("nope", "x", { mode: "approval-required" }, null))).message,
        ).toContain("no project nope")
      }),
    ),
  )

  it.live("sends titleSeed with a message only when given one", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        yield* t3.sendMessage("th-1", "long prompt", "deploy failed")
        yield* t3.sendMessage("th-1", "again")
        expect(state.commands[0]).toMatchObject({ titleSeed: "deploy failed" })
        expect(state.commands[1]).not.toHaveProperty("titleSeed")
      }),
    ),
  )

  it.live("dispatches a message to start the run immediately", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        const messageId = yield* t3.sendMessage("th-1", "Reply with exactly: pong")
        expect(state.commands[0]).toMatchObject({
          type: "message.dispatch",
          threadId: "th-1",
          messageId,
          text: "Reply with exactly: pong",
          attachments: [],
          dispatchMode: { type: "start_immediately" },
        })
      }),
    ),
  )

  describe("through T3's MCP tools", () => {
    const recording = (result: (call: number) => Effect.Effect<string, ThreadSendUnavailable | ThreadSendFailed>) => {
      const calls: Array<{ threadId: string; text: string }> = []
      const send: ThreadSend = (threadId, text) => {
        calls.push({ threadId, text })
        return result(calls.length)
      }
      return { calls, send }
    }

    it.live("sends the message there, not on the socket, and answers the id T3 gave it", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const mcp = recording(() => Effect.succeed("message:mcp:1"))
          const { t3, state } = yield* harness({ threadSend: mcp.send })
          expect(yield* t3.sendMessage("th-1", "Reply with exactly: pong")).toBe("message:mcp:1")
          expect(mcp.calls).toEqual([{ threadId: "th-1", text: "Reply with exactly: pong" }])
          expect(state.commands).toEqual([])
        }),
      ),
    )

    it.live("asks T3 to name the thread, showing the seed until it has", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const mcp = recording(() => Effect.succeed("message:mcp:1"))
          const { t3, state } = yield* harness({ threadSend: mcp.send })
          yield* t3.sendMessage("th-1", "long prompt", "deploy failed")
          expect(state.commands).toMatchObject([
            { type: "thread.metadata.update", threadId: "th-1", title: "deploy failed", regenerateTitle: true },
          ])
        }),
      ),
    )

    it.live("still answers the message when T3 refuses the title", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const mcp = recording(() => Effect.succeed("message:mcp:1"))
          const { t3, state } = yield* harness({ threadSend: mcp.send })
          state.failDispatch = "busy"
          expect(yield* t3.sendMessage("th-1", "long prompt", "deploy failed")).toBe("message:mcp:1")
        }),
      ),
    )

    it.live("falls back to the socket, seed and all, when there is no t3 CLI that can", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const mcp = recording(() => Effect.fail(new ThreadSendUnavailable({ message: "no t3" })))
          const { t3, state } = yield* harness({ threadSend: mcp.send })
          const messageId = yield* t3.sendMessage("th-1", "long prompt", "deploy failed")
          yield* t3.sendMessage("th-1", "again")
          expect(mcp.calls).toHaveLength(2)
          expect(state.commands).toMatchObject([
            { type: "message.dispatch", threadId: "th-1", messageId, text: "long prompt", titleSeed: "deploy failed" },
            { type: "message.dispatch", threadId: "th-1", text: "again" },
          ])
        }),
      ),
    )

    it.live("fails with T3's reason, and sends nothing else, when T3 refuses the message", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const mcp = recording(() => Effect.fail(new ThreadSendFailed({ message: "T3 refused the message: gone" })))
          const { t3, state } = yield* harness({ threadSend: mcp.send })
          const error = yield* Effect.flip(t3.sendMessage("th-1", "hi", "hi"))
          expect(error).toBeInstanceOf(T3Error)
          expect(error.message).toBe("T3 refused the message: gone")
          expect(state.commands).toEqual([])
        }),
      ),
    )

    it.effect("reads the message id from `t3 thread send --json`", () =>
      Effect.gen(function* () {
        const out = JSON.stringify({
          threadId: "th-1",
          messageId: "message:mcp:7",
          runId: "r",
          status: "starting",
          delivery: "started",
        })
        expect(yield* readSent(out)).toBe("message:mcp:7")
      }),
    )

    it.effect("says so when T3 took the message as an answer, or printed something else", () =>
      Effect.gen(function* () {
        const answered = yield* Effect.flip(
          readSent(JSON.stringify({ threadId: "th-1", requestId: "q", delivery: "answered" })),
        )
        expect(answered.message).toContain("answer to a question")
        const junk = yield* Effect.flip(readSent("Sent."))
        expect(junk.message).toContain("unexpected")
      }),
    )
  })

  it.live.each(["accept", "acceptAlways", "decline"] as const)("answers an approval with %s", (decision) =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        yield* t3.respond("th-1", "req-7", decision)
        expect(state.commands).toMatchObject([
          { type: "runtime-request.respond", threadId: "th-1", requestId: "req-7", decision },
        ])
      }),
    ),
  )

  it.live("answers a question with runtime-request.respond carrying answers and no decision", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        yield* t3.answer("th-1", "req-8", { q1: "a", q2: ["x", "y"] })
        const [cmd] = state.commands
        expect(cmd).toEqual({
          type: "runtime-request.respond",
          commandId: expect.any(String),
          threadId: "th-1",
          requestId: "req-8",
          answers: { q1: "a", q2: ["x", "y"] },
        })
        expect(cmd).not.toHaveProperty("decision")
      }),
    ),
  )

  it.live("lists the models of enabled providers, with each provider's modes (all four when it lists none)", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        state.providers = [
          ...state.providers,
          {
            instanceId: "codex",
            driver: "codex",
            displayName: "Codex",
            enabled: true,
            supportedRuntimeModes: ["approval-required", "full-access"],
            models: [{ slug: "gpt-x", name: "GPT X" }],
          },
          { instanceId: "off", driver: "x", enabled: false, models: [{ slug: "m", name: "M" }] },
          { instanceId: "empty", driver: "y", enabled: true, models: [] },
        ]
        expect(yield* t3.listModels).toEqual([
          {
            selection: { instanceId: "claudeAgent", model: "claude-test" },
            label: "Claude Test",
            provider: "Claude",
            runtimeModes: ["approval-required", "auto-accept-edits", "auto", "full-access"],
          },
          {
            selection: { instanceId: "codex", model: "gpt-x" },
            label: "GPT X",
            provider: "Codex",
            runtimeModes: ["approval-required", "full-access"],
          },
        ])
      }),
    ),
  )

  it.live("creates a thread with the given model, and turns auto into full-access when its provider has no auto", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        state.providers = [
          {
            instanceId: "codex",
            driver: "codex",
            enabled: true,
            supportedRuntimeModes: ["approval-required", "full-access"],
            models: [{ slug: "gpt-x", name: "GPT X" }],
          },
        ]
        yield* t3.createThread(PROJECT.id, "x", { mode: "auto" }, { instanceId: "codex", model: "gpt-x" })
        expect(state.commands[0]).toMatchObject({
          type: "thread.create",
          modelSelection: { instanceId: "codex", model: "gpt-x" },
          runtimeMode: "full-access",
        })
      }),
    ),
  )

  it.live("a stand-in for an unsupported mode never passes the Group's limit", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        const modes = (supportedRuntimeModes: (typeof state.providers)[number]["supportedRuntimeModes"]) => {
          state.providers = [{ ...state.providers[0]!, supportedRuntimeModes }]
        }
        const ran = (runtime: Parameters<typeof t3.createThread>[2]) =>
          Effect.map(t3.createThread(PROJECT.id, "x", runtime, null), () => {
            const last = state.commands.at(-1)!
            return "runtimeMode" in last ? last.runtimeMode : null
          })
        modes(["approval-required", "full-access"])
        expect(yield* ran({ mode: "auto", limit: "auto" })).toBe("approval-required")
        expect(yield* ran({ mode: "auto-accept-edits" })).toBe("approval-required")
        modes(["approval-required", "auto"])
        expect(yield* ran({ mode: "full-access" })).toBe("auto")
        expect(yield* ran({ mode: "auto", limit: "auto" })).toBe("auto")
      }),
    ),
  )

  it.live(
    "waits for the thread's last turn to end before its mode changes, and says so when it doesn't",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { t3, state } = yield* harness()
          state.failDispatch = "Failed to dispatch orchestration command thread.runtime-mode.set (x)."
          yield* Effect.sleep("500 millis").pipe(
            Effect.andThen(Effect.sync(() => void (state.failDispatch = null))),
            Effect.forkScoped,
          )
          yield* t3.setRuntimeMode("old", { mode: "full-access" }, null)
          expect(state.commands).toMatchObject([{ type: "thread.runtime-mode.set", runtimeMode: "full-access" }])
          state.failDispatch = "Failed to dispatch orchestration command thread.runtime-mode.set (x)."
          const error = yield* Effect.flip(t3.setRuntimeMode("old", { mode: "approval-required" }, null))
          expect(error.message).toContain("its last turn may still be running")
        }),
      ),
    20_000,
  )

  it.live("keeps auto for a provider that supports it", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        yield* t3.createThread(PROJECT.id, "x", { mode: "auto" }, null)
        expect(state.commands[0]).toMatchObject({ runtimeMode: "auto" })
      }),
    ),
  )

  it.live("sets the runtime mode of an existing thread when it differs, and not when it already matches", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        yield* t3.setRuntimeMode("old", { mode: "full-access" }, null)
        expect(state.commands).toMatchObject([
          { type: "thread.runtime-mode.set", threadId: "old", runtimeMode: "full-access" },
        ])
        state.commands.length = 0
        state.shellMode = "full-access"
        yield* t3.setRuntimeMode("old", { mode: "full-access" }, null)
        expect(state.commands).toEqual([])
      }),
    ),
  )

  it.live("moves an existing thread to the Bot's model first, and not when it already runs it", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        state.shellMode = "full-access"
        const model = { instanceId: "claudeAgent", model: "claude-other" }
        yield* t3.setRuntimeMode("old", { mode: "full-access" }, model)
        expect(state.commands).toMatchObject([
          { type: "thread.model-selection.set", threadId: "old", modelSelection: model },
        ])
        state.commands.length = 0
        state.shellModel = model
        yield* t3.setRuntimeMode("old", { mode: "full-access" }, model)
        expect(state.commands).toEqual([])
      }),
    ),
  )

  it.live("back on Project default, an existing thread moves to the project's default model", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        state.shellMode = "full-access"
        const projectDefault = { instanceId: "claudeAgent", model: "claude-default" }
        state.projectDefault = projectDefault
        yield* t3.setRuntimeMode("old", { mode: "full-access" }, null)
        expect(state.commands).toMatchObject([
          { type: "thread.model-selection.set", threadId: "old", modelSelection: projectDefault },
        ])
        state.commands.length = 0
        state.projectDefault = null
        yield* t3.setRuntimeMode("old", { mode: "full-access" }, null)
        expect(state.commands).toEqual([])
      }),
    ),
  )

  it.live("stops a thread", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        yield* t3.stop("th-1")
        expect(state.commands).toMatchObject([{ type: "thread.stop", threadId: "th-1" }])
      }),
    ),
  )

  it.live("turns T3's dispatch error into a T3Error with its message", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3, state } = yield* harness()
        state.failDispatch = "Thread is archived"
        const error = yield* Effect.flip(t3.stop("th-1"))
        expect(error).toBeInstanceOf(T3Error)
        expect(error.message).toBe("Thread is archived")
      }),
    ),
  )

  it.live("reports a rejected session instead of hanging", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { t3 } = yield* harness({ token: "wrong" })
        expect((yield* Effect.flip(t3.stop("th-1"))).message).toContain("HTTP 401")
      }),
    ),
  )

  describe("followThread", () => {
    it.live("streams text, a step and an approval, then ends at Completed", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { t3, state } = yield* harness()
          const th = "th-follow"
          const events = yield* Stream.runCollect(t3.followThread(th, "t_1", "msg-1")).pipe(Effect.forkChild)
          yield* Effect.sleep("200 millis")
          state.emit(th, "run.updated", run(th, "running", { userMessageId: "msg-1" }))
          state.emit(th, "turn-item.updated", {
            id: "i1",
            runId: "run-1",
            type: "command_execution",
            status: "running",
            input: "ls",
          })
          state.emit(th, "turn-item.updated", {
            id: "ap",
            runId: "run-1",
            type: "approval_request",
            status: "pending",
            requestId: "req-1",
            requestKind: "command",
            title: "Bash",
            prompt: "Run ls?",
          })
          state.emit(th, "message.updated", { id: "a1", runId: "run-1", role: "assistant", text: "pong" })
          state.emit(th, "run.updated", run(th, "completed", { userMessageId: "msg-1" }))
          const got = yield* Fiber.join(events)
          expect([...got].map((e) => e._tag)).toEqual(["Step", "ApprovalRequested", "Text", "Completed"])
        }),
      ),
    )

    it.live("ends at Failed and at Stopped", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { t3, state } = yield* harness()
          state.emit("th-f", "run.updated", run("th-f", "failed", { userMessageId: "m" }))
          state.emit("th-s", "run.updated", run("th-s", "cancelled", { userMessageId: "m" }))
          const failed = yield* Stream.runCollect(t3.followThread("th-f", "t_f", "m"))
          const stopped = yield* Stream.runCollect(t3.followThread("th-s", "t_s", "m"))
          expect([...failed].map((e) => e._tag)).toEqual(["Failed"])
          expect([...stopped].map((e) => e._tag)).toEqual(["Stopped"])
        }),
      ),
    )

    it.live("recovers when the T3 socket drops mid-turn and still ends the turn once", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { t3, state, drop, restore } = yield* harness()
          const th = "th-drop"
          const events = yield* Stream.runCollect(t3.followThread(th, "t_1", "msg-1")).pipe(Effect.forkChild)
          yield* Effect.sleep("200 millis")
          state.emit(th, "run.updated", run(th, "running", { userMessageId: "msg-1" }))
          state.emit(th, "message.updated", { id: "a1", runId: "run-1", role: "assistant", text: "Hel" })
          yield* Effect.sleep("200 millis")
          yield* drop
          // T3 keeps working while the connector is cut off.
          state.emit(th, "message.updated", { id: "a1", runId: "run-1", role: "assistant", text: "Hello" })
          state.emit(th, "run.updated", run(th, "completed", { userMessageId: "msg-1" }))
          yield* Effect.sleep("300 millis")
          yield* restore
          const got = yield* Fiber.join(events)
          const list = [...got]
          expect(list.at(-1)).toEqual({ _tag: "Completed", turnId: "t_1", text: "Hello" })
          expect(list.filter((e) => e._tag === "Completed")).toHaveLength(1)
          expect(state.tickets.size).toBeGreaterThanOrEqual(2)
        }),
      ),
    )

    it.live(
      "keeps following through more drops than the retry limit when each attempt makes progress",
      () =>
        Effect.scoped(
          Effect.gen(function* () {
            const { t3, state, drop, restore } = yield* harness()
            const th = "th-many-drops"
            const events = yield* Stream.runCollect(t3.followThread(th, "t_1", "msg-1")).pipe(Effect.forkChild)
            yield* Effect.sleep("200 millis")
            state.emit(th, "run.updated", run(th, "running", { userMessageId: "msg-1" }))
            for (let i = 1; i <= 10; i++) {
              state.emit(th, "message.updated", { id: "a1", runId: "run-1", role: "assistant", text: `part ${i}` })
              yield* Effect.sleep("200 millis")
              const before = state.tickets.size
              yield* drop
              yield* Effect.sleep("100 millis")
              yield* restore
              while (state.tickets.size === before) yield* Effect.sleep("50 millis")
              yield* Effect.sleep("200 millis")
            }
            state.emit(th, "run.updated", run(th, "completed", { userMessageId: "msg-1" }))
            const list = [...(yield* Fiber.join(events))]
            expect(list.at(-1)).toMatchObject({ _tag: "Completed", text: "part 10" })
          }),
        ),
      40_000,
    )
  })
})
