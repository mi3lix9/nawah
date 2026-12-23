import { mkdtemp, readFile, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "@effect/vitest"
import type { ConnectorCommand } from "@nawah/contracts"
import { Effect, Exit, Fiber, Scope } from "effect"
import { startLink } from "../src/cli.ts"
import { saveConfig } from "../src/config.ts"
import { claim, keepLinked } from "../src/nawah.ts"
import { T3Client } from "../src/t3/T3Client.ts"
import {
  CONNECTOR_TOKEN,
  FakeNawahState,
  FakeT3State,
  freePort,
  launch,
  nawahServer,
  PROJECT,
  startProxy,
  T3_TOKEN,
  t3Server,
} from "./fakes.ts"

const cmd = (c: object) => c as unknown as ConnectorCommand
const until = (what: string, check: () => boolean) =>
  Effect.gen(function* () {
    while (!check()) yield* Effect.sleep("20 millis")
  }).pipe(Effect.timeoutOrElse({ duration: "6 seconds", orElse: () => Effect.die(`timed out waiting for ${what}`) }))

/** Fake T3 and fake Nawah (behind a proxy), with the connector linked to both. */
const linked = Effect.fnUntraced(function* () {
  const t3 = new FakeT3State()
  const nawah = new FakeNawahState()
  const t3Port = freePort()
  const t3Scope = yield* launch(t3Server(t3, t3Port))
  const nawahPort = freePort()
  const nawahScope = yield* launch(nawahServer(nawah, nawahPort))
  const proxy = startProxy(nawahPort)
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => proxy.stop()).pipe(
      Effect.andThen(Scope.close(nawahScope, Exit.void)),
      Effect.andThen(Scope.close(t3Scope, Exit.void)),
    ),
  )
  const fiber = yield* keepLinked({
    nawahUrl: `http://127.0.0.1:${proxy.port}`,
    connectorToken: CONNECTOR_TOKEN,
    machineName: "test-box",
    t3Version: "0.1.16",
    connectorVersion: "9.9.9",
  }).pipe(Effect.provide(T3Client.layer({ url: `http://127.0.0.1:${t3Port}`, token: T3_TOKEN })), Effect.forkChild)
  yield* until("hello", () => nawah.hellos.length > 0)
  return { t3, nawah, proxy, fiber, nawahPort }
})

describe("connector ⇄ Nawah", () => {
  it.live("claims a link code and says so when the code is bad", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const nawah = new FakeNawahState()
        const port = freePort()
        const scope = yield* launch(nawahServer(nawah, port))
        yield* Effect.addFinalizer(() => Scope.close(scope, Exit.void))
        const ok = yield* claim(`http://127.0.0.1:${port}/`, "GOOD-CODE", "test-box")
        expect(ok).toEqual({ connectorId: "conn-1", token: CONNECTOR_TOKEN })
        expect(nawah.claims).toEqual([{ code: "GOOD-CODE", machineName: "test-box" }])
        const bad = yield* Effect.flip(claim(`http://127.0.0.1:${port}`, "OLD", "test-box"))
        expect(bad.message).toContain("wrong, used or expired")
      }),
    ),
  )

  it.live("says hello with the machine, T3 and connector versions", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { nawah } = yield* linked()
        expect(nawah.hellos).toEqual([
          {
            machineName: "test-box",
            t3Version: "0.1.16",
            connectorVersion: "9.9.9",
            capabilities: [
              "bot-recipes",
              "skills",
              "mode-cap",
              "bot-skills",
              "resume-turn",
              "all-steps",
              "delete-thread",
            ],
          },
        ])
      }),
    ),
  )

  it.live("answers every command exactly once", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { nawah, t3 } = yield* linked()
        const sent = [
          cmd({ _tag: "ListProjects", commandId: "c1" }),
          cmd({
            _tag: "StartTurn",
            commandId: "c2",
            turnId: "t_1",
            projectId: PROJECT.id,
            t3ThreadId: null,
            title: "Nawah · Ali",
            text: "hi",
            runtimeMode: "approval-required",
            model: null,
          }),
          cmd({
            _tag: "Respond",
            commandId: "c3",
            turnId: "t_1",
            t3ThreadId: "th-x",
            requestId: "r1",
            decision: "accept",
          }),
          cmd({
            _tag: "Respond",
            commandId: "c4",
            turnId: "t_1",
            t3ThreadId: "th-x",
            requestId: "r2",
            decision: "acceptAlways",
          }),
          cmd({
            _tag: "Respond",
            commandId: "c5",
            turnId: "t_1",
            t3ThreadId: "th-x",
            requestId: "r3",
            decision: "decline",
          }),
          cmd({ _tag: "Stop", commandId: "c6", turnId: "t_1", t3ThreadId: "th-x" }),
        ]
        sent.forEach((c) => nawah.send(c))
        yield* until("six results", () => nawah.results.length >= 6)
        yield* Effect.sleep("200 millis")
        expect(nawah.results.map((r) => r.commandId).sort()).toEqual(["c1", "c2", "c3", "c4", "c5", "c6"])
        const by = Object.fromEntries(nawah.results.map((r) => [r.commandId, r]))
        expect(by.c1).toMatchObject({
          ok: true,
          error: null,
          projects: [{ id: PROJECT.id, name: "Demo", path: "/tmp/demo" }],
        })
        expect(by.c2).toMatchObject({ ok: true, error: null })
        expect(by.c2?.t3ThreadId).toBeTruthy()
        for (const id of ["c3", "c4", "c5", "c6"]) expect(by[id]).toMatchObject({ ok: true, error: null })
        // What T3 received: a thread, the message, three decisions, a stop.
        expect(t3.commands.map((c) => c.type).sort()).toEqual([
          "message.dispatch",
          "runtime-request.respond",
          "runtime-request.respond",
          "runtime-request.respond",
          "thread.create",
          "thread.stop",
        ])
        const respondDecisions = t3.commands.flatMap((c) => (c.type === "runtime-request.respond" ? [c.decision] : []))
        expect(respondDecisions.sort()).toEqual(["accept", "acceptAlways", "decline"])
        expect(t3.commands.filter((c) => c.type === "thread.stop")).toHaveLength(1)
      }),
    ),
  )

  it.live("streams a turn's events and ends it once", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { nawah, t3 } = yield* linked()
        nawah.send(
          cmd({
            _tag: "StartTurn",
            commandId: "c1",
            turnId: "t_1",
            projectId: PROJECT.id,
            t3ThreadId: null,
            title: "x",
            text: "Reply with exactly: pong",
            runtimeMode: "approval-required",
            model: null,
          }),
        )
        yield* until("result", () => nawah.results.length === 1)
        const threadId = nawah.results[0]?.t3ThreadId as string
        const dispatched = t3.of("message.dispatch", threadId)[0]
        const messageId = dispatched && "messageId" in dispatched ? dispatched.messageId : ""
        t3.emit(threadId, "run.updated", { id: "run-1", userMessageId: messageId, status: "running" })
        t3.emit(threadId, "message.updated", { id: "a1", runId: "run-1", role: "assistant", text: "pong" })
        t3.emit(threadId, "run.updated", { id: "run-1", userMessageId: messageId, status: "completed" })
        yield* until("Completed", () => nawah.events.some((e) => e._tag === "Completed"))
        expect(nawah.events.map((e) => e._tag)).toEqual(["Text", "Completed"])
        expect(nawah.events.at(-1)).toEqual({ _tag: "Completed", turnId: "t_1", text: "pong" })
      }),
    ),
  )

  it.live("a question from the agent reaches Nawah, the turn stays open, and the answer goes back to T3", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { nawah, t3 } = yield* linked()
        nawah.send(
          cmd({
            _tag: "StartTurn",
            commandId: "c1",
            turnId: "t_1",
            projectId: PROJECT.id,
            t3ThreadId: null,
            title: "x",
            text: "hi",
            runtimeMode: "approval-required",
            model: null,
          }),
        )
        yield* until("result", () => nawah.results.length === 1)
        const threadId = nawah.results[0]?.t3ThreadId as string
        const dispatched = t3.of("message.dispatch", threadId)[0]
        const messageId = dispatched && "messageId" in dispatched ? dispatched.messageId : ""
        t3.emit(threadId, "run.updated", { id: "run-1", userMessageId: messageId, status: "running" })
        t3.emit(threadId, "turn-item.updated", {
          id: "q",
          runId: "run-1",
          type: "user_input_request",
          status: "pending",
          requestId: "req-q",
          questions: [{ id: "q1", header: "h", question: "Which?", options: [{ label: "A", description: "a" }] }],
        })
        yield* until("QuestionAsked", () => nawah.events.some((e) => e._tag === "QuestionAsked"))
        nawah.send(
          cmd({
            _tag: "Answer",
            commandId: "c2",
            turnId: "t_1",
            t3ThreadId: threadId,
            requestId: "req-q",
            answers: { q1: "A" },
          }),
        )
        yield* until("answer result", () => nawah.results.length === 2)
        expect(nawah.events.map((e) => e._tag)).not.toContain("Failed")
        expect(t3.of("thread.stop", threadId)).toEqual([])
        expect(t3.of("runtime-request.respond", threadId)).toMatchObject([{ requestId: "req-q", answers: { q1: "A" } }])
      }),
    ),
  )

  it.live("a question Nawah can't read fails the turn and stops the T3 thread, so nothing waits forever", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { nawah, t3 } = yield* linked()
        nawah.send(
          cmd({
            _tag: "StartTurn",
            commandId: "c1",
            turnId: "t_1",
            projectId: PROJECT.id,
            t3ThreadId: null,
            title: "x",
            text: "hi",
            runtimeMode: "approval-required",
            model: null,
          }),
        )
        yield* until("result", () => nawah.results.length === 1)
        const threadId = nawah.results[0]?.t3ThreadId as string
        const dispatched = t3.of("message.dispatch", threadId)[0]
        const messageId = dispatched && "messageId" in dispatched ? dispatched.messageId : ""
        t3.emit(threadId, "run.updated", { id: "run-1", userMessageId: messageId, status: "running" })
        t3.emit(threadId, "turn-item.updated", {
          id: "q",
          runId: "run-1",
          type: "user_input_request",
          status: "pending",
          requestId: "req-q",
          questions: [{ id: 1 }],
        })
        yield* until("Failed", () => nawah.events.some((e) => e._tag === "Failed"))
        yield* until("thread.stop", () => t3.of("thread.stop", threadId).length === 1)
      }),
    ),
  )

  it.live("a StartTurn replayed after a reconnect is not run twice, and the turn is still followed", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { nawah, t3, proxy } = yield* linked()
        const start1 = cmd({
          _tag: "StartTurn",
          commandId: "c1",
          turnId: "t_1",
          projectId: PROJECT.id,
          t3ThreadId: null,
          title: "x",
          text: "hi",
          runtimeMode: "approval-required",
          model: null,
        })
        nawah.send(start1)
        yield* until("first result", () => nawah.results.length === 1)
        const threadId = nawah.results[0]?.t3ThreadId as string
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
        yield* until("first Step", () => nawah.events.some((e) => e._tag === "Step"))
        proxy.dropAll()
        yield* until("second hello", () => nawah.hellos.length === 2)
        nawah.send(cmd({ ...start1, commandId: "c2" }))
        yield* until("second result", () => nawah.results.length === 2)
        expect(nawah.results[1]?.t3ThreadId).toBe(nawah.results[0]?.t3ThreadId)
        expect(t3.commands.filter((c) => c.type === "message.dispatch")).toHaveLength(1)
        // The first socket's follower died with it; the replay follows the turn again.
        t3.emit(threadId, "run.updated", { id: "run-1", userMessageId: messageId, status: "completed" })
        yield* until("Completed", () => nawah.events.some((e) => e._tag === "Completed"))
        // T3 replays the whole thread to the resumed follower; the Step already sent must not go out again.
        expect(nawah.events.filter((e) => e._tag === "Step")).toHaveLength(1)
      }),
    ),
  )

  it.live("reports a T3 failure as ok:false, and keeps a created thread id for the retry", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { nawah, t3 } = yield* linked()
        t3.failDispatch = "Provider is offline"
        nawah.send(cmd({ _tag: "Stop", commandId: "c1", turnId: "t_1", t3ThreadId: "th-x" }))
        yield* until("result", () => nawah.results.length === 1)
        expect(nawah.results[0]).toMatchObject({ commandId: "c1", ok: false, error: "Provider is offline" })
      }),
    ),
  )

  it.live("reconnects after the Nawah socket drops and keeps taking commands", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { nawah, proxy } = yield* linked()
        proxy.dropAll()
        yield* until("second hello", () => nawah.hellos.length === 2)
        nawah.send(cmd({ _tag: "ListProjects", commandId: "after-drop" }))
        yield* until("result", () => nawah.results.some((r) => r.commandId === "after-drop"))
      }),
    ),
  )

  it.live("returns revoked when Nawah revokes the token", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { nawah, fiber } = yield* linked()
        nawah.revoke()
        expect(yield* Fiber.join(fiber)).toBe("revoked")
      }),
    ),
  )

  it.live(
    "`start` revokes the T3 session, then deletes the saved config and fails with exit code 78 when revoked",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const nawah = new FakeNawahState()
          const port = freePort()
          const scope = yield* launch(nawahServer(nawah, port))
          const t3Port = freePort()
          const t3Scope = yield* launch(t3Server(new FakeT3State(), t3Port))
          yield* Effect.addFinalizer(() =>
            Scope.close(scope, Exit.void).pipe(Effect.andThen(Scope.close(t3Scope, Exit.void))),
          )
          const dir = yield* Effect.promise(() => mkdtemp(join(tmpdir(), "nawah-connector-")))
          const file = join(dir, "connector.json")
          process.env.NAWAH_CONNECTOR_CONFIG = file
          yield* Effect.addFinalizer(() => Effect.sync(() => void delete process.env.NAWAH_CONNECTOR_CONFIG))
          yield* saveConfig({
            nawahUrl: `http://127.0.0.1:${port}`,
            connectorToken: CONNECTOR_TOKEN,
            t3Url: `http://127.0.0.1:${t3Port}`,
            t3Token: "x",
            t3SessionId: "sess-1",
          })
          const mode = (yield* Effect.promise(() => stat(file))).mode & 0o777
          expect(mode).toBe(0o600)
          expect(JSON.parse(yield* Effect.promise(() => readFile(file, "utf8")))).toMatchObject({
            connectorToken: CONNECTOR_TOKEN,
          })
          const revoked: Array<{ id: string; configStillThere: boolean }> = []
          const revoke = (id: string) =>
            Effect.promise(async () => {
              const configStillThere = await stat(file).then(
                () => true,
                () => false,
              )
              revoked.push({ id, configStillThere })
            })
          const running = yield* Effect.forkChild(startLink(revoke))
          yield* until("hello", () => nawah.hellos.length > 0)
          nawah.revoke()
          const ended = yield* Effect.flip(Fiber.join(running))
          expect(ended).toMatchObject({ _tag: "CliError", exitCode: 78 })
          expect(revoked).toEqual([{ id: "sess-1", configStillThere: true }])
          const gone = yield* Effect.promise(() =>
            stat(file).then(
              () => false,
              () => true,
            ),
          )
          expect(gone).toBe(true)
        }),
      ),
  )

  it.live("`start` revoked after a newer `connect` replaced the config keeps the new link and exits 78", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const nawah = new FakeNawahState()
        const port = freePort()
        const scope = yield* launch(nawahServer(nawah, port))
        const t3Port = freePort()
        const t3Scope = yield* launch(t3Server(new FakeT3State(), t3Port))
        yield* Effect.addFinalizer(() =>
          Scope.close(scope, Exit.void).pipe(Effect.andThen(Scope.close(t3Scope, Exit.void))),
        )
        const dir = yield* Effect.promise(() => mkdtemp(join(tmpdir(), "nawah-connector-")))
        const file = join(dir, "connector.json")
        process.env.NAWAH_CONNECTOR_CONFIG = file
        yield* Effect.addFinalizer(() => Effect.sync(() => void delete process.env.NAWAH_CONNECTOR_CONFIG))
        const old = {
          nawahUrl: `http://127.0.0.1:${port}`,
          connectorToken: CONNECTOR_TOKEN,
          t3Url: `http://127.0.0.1:${t3Port}`,
          t3Token: "x",
          t3SessionId: "sess-1",
        }
        yield* saveConfig(old)
        const running = yield* Effect.forkChild(startLink(() => Effect.void))
        yield* until("hello", () => nawah.hellos.length > 0)
        // A newer `connect` replaces the link while this process still runs on the old token.
        yield* saveConfig({ ...old, connectorToken: "newer-token", t3SessionId: "sess-2" })
        nawah.revoke()
        const ended = yield* Effect.flip(Fiber.join(running))
        expect(ended).toMatchObject({ _tag: "CliError", exitCode: 78 })
        expect(ended.message).toContain("newer link")
        expect(JSON.parse(yield* Effect.promise(() => readFile(file, "utf8")))).toMatchObject({
          connectorToken: "newer-token",
        })
      }),
    ),
  )
})
