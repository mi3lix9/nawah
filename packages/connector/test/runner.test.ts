import { describe, expect, it } from "@effect/vitest"
import type { CommandResult, ConnectorCommand, TurnEvent } from "@nawah/contracts"
import { Duration, Effect, Exit, Scope } from "effect"
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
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
    runtimeMode: "approval-required",
    model: null,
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

  const withRunner = <A>(
    use: (
      t3: FakeT3State,
      runner: Effect.Success<ReturnType<typeof makeRunner>>,
    ) => Effect.Effect<A, unknown, Scope.Scope>,
  ) =>
    Effect.scoped(
      Effect.gen(function* () {
        const t3 = new FakeT3State()
        const port = freePort()
        const t3Scope = yield* launch(t3Server(t3, port))
        yield* Effect.addFinalizer(() => Scope.close(t3Scope, Exit.void))
        const layer = T3Client.layer({ url: `http://127.0.0.1:${port}`, token: T3_TOKEN })
        const runner = yield* makeRunner().pipe(Effect.provide(layer))
        return yield* use(t3, runner)
      }),
    )

  it.live("ListProjects gives each project once, and no Bot's own folder", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const t3 = new FakeT3State()
        const port = freePort()
        const t3Scope = yield* launch(t3Server(t3, port))
        yield* Effect.addFinalizer(() => Scope.close(t3Scope, Exit.void))
        const runner = yield* makeRunner(new Map(), undefined, "/home/ann/.nawah/bots").pipe(
          Effect.provide(T3Client.layer({ url: `http://127.0.0.1:${port}`, token: T3_TOKEN })),
        )
        const near = { id: "p-near", title: "Near", workspaceRoot: "/home/ann/.nawah/bots-site" }
        t3.extraProjects.push(near, { id: "p-bot", title: "helper", workspaceRoot: "/home/ann/.nawah/bots/helper" })
        // T3 sends the folders without a git remote a second time.
        t3.resent.push(near)
        const s = session()
        yield* runner.handle({ _tag: "ListProjects", commandId: "c1" } as unknown as ConnectorCommand, s.sink)
        expect(s.results[0]?.projects?.map((p) => p.id)).toEqual([PROJECT.id, "p-near"])
      }),
    ),
  )

  it.live("DeleteThread deletes a summary's thread, and refuses every other whatever the server says", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const t3 = new FakeT3State()
        const port = freePort()
        const t3Scope = yield* launch(t3Server(t3, port))
        yield* Effect.addFinalizer(() => Scope.close(t3Scope, Exit.void))
        const root = "/home/ann/.nawah/bots"
        const claude = mkdtempSync(join(tmpdir(), "nawah-claude-"))
        yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(claude, { recursive: true, force: true })))
        const ours = join(claude, "-home-ann--nawah-bots-nawah-sum-1")
        const others = ["-home-ann-work", "-home-ann--nawah-bots-nawah-sum-12"].map((n) => join(claude, n))
        for (const dir of [ours, ...others]) mkdirSync(dir)
        const runner = yield* makeRunner(new Map(), undefined, root, null, claude).pipe(
          Effect.provide(T3Client.layer({ url: `http://127.0.0.1:${port}`, token: T3_TOKEN })),
        )
        const folders = {
          mine: "/home/ann/work",
          bot: `${root}/helper`,
          inside: `${root}/helper/nawah_sum_1`,
          elsewhere: "/tmp/nawah_sum_1",
          summary: `${root}/nawah_sum_1`,
        }
        for (const [name, workspaceRoot] of Object.entries(folders)) {
          t3.extraProjects.push({ id: `p-${name}`, title: name, workspaceRoot })
          t3.extraThreads.push({ id: `th-${name}`, projectId: `p-${name}` })
        }
        t3.extraThreads.push({ id: "th-lost", projectId: "p-unknown" }, { id: "th-summary-2", projectId: "p-summary" })
        const ask = (t3ThreadId: string) =>
          Effect.gen(function* () {
            const s = session()
            yield* runner.handle(
              { _tag: "DeleteThread", commandId: "c1", t3ThreadId } as unknown as ConnectorCommand,
              s.sink,
            )
            return s.results[0]?.ok
          })
        for (const name of ["mine", "bot", "inside", "elsewhere", "lost"]) expect(yield* ask(`th-${name}`)).toBe(false)
        expect(t3.commands).toEqual([])
        expect(yield* ask("th-summary")).toBe(true)
        expect(t3.commands).toMatchObject([{ type: "thread.delete", threadId: "th-summary" }])
        // Claude's transcripts of the folder go with its last thread, and no others.
        expect(existsSync(ours)).toBe(true)
        t3.extraThreads.splice(
          t3.extraThreads.findIndex((t) => t.id === "th-summary"),
          1,
        )
        expect(yield* ask("th-summary-2")).toBe(true)
        expect(existsSync(ours)).toBe(false)
        expect(others.every((dir) => existsSync(dir))).toBe(true)
        // Gone already.
        expect(yield* ask("th-nobody")).toBe(true)
      }),
    ),
  )

  it.live("StartTurn with hideInT3 tags the thread before its message, every turn; without it, never", () =>
    withRunner((t3, runner) =>
      Effect.gen(function* () {
        const s = session()
        const hidden = { ...(start("c1") as object), hideInT3: true } as unknown as ConnectorCommand
        yield* runner.handle(hidden, s.sink)
        const threadId = s.results[0]?.t3ThreadId as string
        const kinds = t3.commands.filter((c) => "threadId" in c && c.threadId === threadId).map((c) => c.type)
        expect(kinds).toEqual(["thread.create", "thread.tag.set", "message.dispatch"])
        expect(t3.of("thread.tag.set", threadId)[0]).toMatchObject({ tag: "bot", tagged: true })
        const again = { ...(hidden as object), commandId: "c2", turnId: "t_2", t3ThreadId: threadId }
        yield* runner.handle(again as unknown as ConnectorCommand, s.sink)
        expect(t3.of("thread.tag.set", threadId)).toHaveLength(2)

        yield* runner.handle({ ...(start("c3") as object), turnId: "t_3" } as unknown as ConnectorCommand, s.sink)
        const shown = s.results[2]?.t3ThreadId as string
        expect(t3.of("thread.tag.set", shown)).toEqual([])
      }),
    ),
  )

  it.live("a tag T3 refuses never fails the turn, and is not tried twice in it", () =>
    withRunner((t3, runner) =>
      Effect.gen(function* () {
        t3.failTag = "busy"
        const s = session()
        yield* runner.handle({ ...(start("c1") as object), hideInT3: true } as unknown as ConnectorCommand, s.sink)
        expect(s.results[0]).toMatchObject({ ok: true, error: null })
        const threadId = s.results[0]?.t3ThreadId as string
        expect(t3.of("thread.create", threadId)).toHaveLength(1)
        expect(t3.of("message.dispatch", threadId)).toHaveLength(1)
      }),
    ),
  )

  it.live("HideThreads tags or untags each thread, skips the ones T3 no longer has, and runs twice the same", () =>
    withRunner((t3, runner) =>
      Effect.gen(function* () {
        t3.missingThreads.add("gone")
        const hide = (commandId: string, hidden: boolean) =>
          Effect.gen(function* () {
            const s = session()
            const cmd = { _tag: "HideThreads", commandId, t3ThreadIds: ["a", "gone", "b"], hidden }
            yield* runner.handle(cmd as unknown as ConnectorCommand, s.sink)
            return s.results[0]
          })
        expect(yield* hide("c1", true)).toMatchObject({ ok: true })
        expect(yield* hide("c2", true)).toMatchObject({ ok: true })
        expect(t3.of("thread.tag.set", "a")).toMatchObject([{ tagged: true }, { tagged: true }])
        expect(yield* hide("c3", false)).toMatchObject({ ok: true })
        expect(t3.of("thread.tag.set", "b").at(-1)).toMatchObject({ tag: "bot", tagged: false })
        t3.failTag = "busy"
        expect(yield* hide("c4", true)).toMatchObject({ ok: false, error: "busy" })
      }),
    ),
  )

  it.live("Answer dispatches runtime-request.respond with the answers and no decision", () =>
    withRunner((t3, runner) =>
      Effect.gen(function* () {
        const s = session()
        const cmd = {
          _tag: "Answer",
          commandId: "c9",
          turnId: "t_1",
          t3ThreadId: "th-1",
          requestId: "req-1",
          answers: { q1: "a", q2: ["x"] },
        } as unknown as ConnectorCommand
        yield* runner.handle(cmd, s.sink)
        expect(s.results).toEqual([{ commandId: "c9", ok: true, error: null }])
        expect(t3.commands).toEqual([
          {
            type: "runtime-request.respond",
            commandId: expect.any(String),
            threadId: "th-1",
            requestId: "req-1",
            answers: { q1: "a", q2: ["x"] },
          },
        ])
      }),
    ),
  )

  it.live("Answer reports a T3 failure as a failed result", () =>
    withRunner((t3, runner) =>
      Effect.gen(function* () {
        t3.failDispatch = "no such request"
        const s = session()
        const cmd = { _tag: "Answer", commandId: "c9", turnId: "t_1", t3ThreadId: "th-1", requestId: "r", answers: {} }
        yield* runner.handle(cmd as unknown as ConnectorCommand, s.sink)
        expect(s.results).toMatchObject([{ commandId: "c9", ok: false, error: "no such request" }])
      }),
    ),
  )

  it.live("ListModels returns T3's models", () =>
    withRunner((_t3, runner) =>
      Effect.gen(function* () {
        const s = session()
        yield* runner.handle({ _tag: "ListModels", commandId: "c8" } as unknown as ConnectorCommand, s.sink)
        expect(s.results).toMatchObject([
          { commandId: "c8", ok: true, models: [{ selection: { instanceId: "claudeAgent", model: "claude-test" } }] },
        ])
      }),
    ),
  )

  it.live("ListSkills returns the project's skills a person may call, else the machine's on an older T3", () =>
    withRunner((t3, runner) =>
      Effect.gen(function* () {
        t3.folderSkills = {
          [PROJECT.workspaceRoot]: [
            { name: "review", shortDescription: "Review a PR", description: "Long text", enabled: true },
            { name: "agent-only", enabled: true, userInvocable: false },
            { name: "off", enabled: false },
          ],
        }
        const s = session()
        const ask = { _tag: "ListSkills", commandId: "k1", projectId: PROJECT.id, botHandle: "atlas", model: null }
        yield* runner.handle(ask as unknown as ConnectorCommand, s.sink)
        expect(s.results[0]).toMatchObject({
          ok: true,
          skills: [
            { name: "machine-skill", description: "On every project" },
            { name: "review", description: "Review a PR" },
          ],
        })

        t3.folderSkills = null
        yield* runner.handle({ ...ask, commandId: "k2" } as unknown as ConnectorCommand, s.sink)
        expect(s.results[1]).toMatchObject({ ok: true, skills: [{ name: "machine-skill" }] })
      }),
    ),
  )

  it.live("ReadSkill reads only a skill the Bot's own list has", () =>
    withRunner((t3, runner) =>
      Effect.gen(function* () {
        const dir = yield* Effect.promise(() => mkdtemp(join(tmpdir(), "nawah-read-")))
        yield* Effect.promise(() => writeFile(join(dir, "SKILL.md"), "# Review"))
        t3.folderSkills = {
          [PROJECT.workspaceRoot]: [
            { name: "review", path: join(dir, "SKILL.md") },
            { name: "off", enabled: false, path: join(dir, "SKILL.md") },
            { name: "nowhere" },
          ],
        }
        const s = session()
        const ask = { _tag: "ReadSkill", projectId: PROJECT.id, botHandle: "atlas", model: null }
        for (const name of ["review", "off", "nowhere", `../../${dir}`])
          yield* runner.handle({ ...ask, commandId: name, name } as unknown as ConnectorCommand, s.sink)
        yield* runner.handle({ ...ask, _tag: "ListSkills", commandId: "list" } as unknown as ConnectorCommand, s.sink)
        yield* Effect.promise(() => rm(dir, { recursive: true }))
        expect(s.results.map((r) => r.ok)).toEqual([true, false, false, false, true])
        expect(s.results[0]!.skillFiles).toEqual({ files: [{ path: "SKILL.md", text: "# Review" }], leftOut: [] })
        expect(s.results[4]!.skills!.map((k) => [k.name, k.place])).toEqual([
          ["machine-skill", null],
          ["nowhere", null],
          ["review", "computer"],
        ])
      }),
    ),
  )

  it.live("StartTurn creates the thread with the Bot's model and mode, and sets the mode on a reused thread", () =>
    withRunner((t3, runner) =>
      Effect.gen(function* () {
        const s = session()
        const model = { instanceId: "claudeAgent", model: "claude-test" }
        const first = { ...(start("c1") as object), runtimeMode: "full-access", model }
        yield* runner.handle(first as unknown as ConnectorCommand, s.sink)
        const threadId = s.results[0]?.t3ThreadId as string
        expect(t3.of("thread.create", threadId)[0]).toMatchObject({ modelSelection: model, runtimeMode: "full-access" })

        const again = { ...first, commandId: "c2", turnId: "t_2", t3ThreadId: "old", runtimeMode: "approval-required" }
        yield* runner.handle(again as unknown as ConnectorCommand, s.sink)
        const kinds = t3.commands.filter((c) => "threadId" in c && c.threadId === "old").map((c) => c.type)
        expect(kinds).toEqual(["thread.runtime-mode.set", "message.dispatch"])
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
