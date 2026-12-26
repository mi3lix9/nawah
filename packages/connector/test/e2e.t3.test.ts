import { execFileSync } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "@effect/vitest"
import type { TurnEvent } from "@nawah/contracts"
import { Effect, Exit, Fiber, Scope, Stream } from "effect"
import { findT3, issueSession, revokeSession } from "../src/discover.ts"
import { claim, keepLinked } from "../src/nawah.ts"
import { T3Client } from "../src/t3/T3Client.ts"
import { threadSendViaCli } from "../src/t3/threadSend.ts"
import { CONNECTOR_TOKEN, FakeNawahState, freePort, launch, nawahServer } from "./fakes.ts"

/**
 * Opt-in: drives the real local T3 Code. `NAWAH_E2E_T3=1 bun run test`.
 * Uses a scratch project at ~/work/nawah-e2e/project, titles every thread "Nawah e2e …", and on the
 * way out archives those threads, removes the project it added and revokes the T3 session it issued.
 * Approvals are only answered `accept` when the request names a path inside the scratch directory.
 */
const SCRATCH = join(homedir(), "work", "nawah-e2e", "project")
const enabled = process.env.NAWAH_E2E_T3 === "1"

type Approval = Extract<TurnEvent, { _tag: "ApprovalRequested" }>

const events = (
  t3: T3Client["Service"],
  threadId: string,
  turnId: string,
  messageId: string,
  onApproval?: (e: Approval) => Effect.Effect<void, unknown>,
) =>
  t3.followThread(threadId, turnId, messageId).pipe(
    Stream.tap((e) => (e._tag === "ApprovalRequested" && onApproval ? onApproval(e) : Effect.void)),
    Stream.runCollect,
    Effect.map((c) => [...c]),
    Effect.timeoutOrElse({ duration: "180 seconds", orElse: () => Effect.die("turn did not finish in 180 s") }),
  )

/** The scratch project's id. If T3 doesn't have it yet it is added now and removed (with its threads, all ours) when the scope closes. */
const scratchProject = Effect.fnUntraced(function* (t3: T3Client["Service"]) {
  const find = () => t3.listProjects.pipe(Effect.map((ps) => ps.find((p) => p.path === SCRATCH)))
  let project = yield* find()
  if (!project) {
    execFileSync("t3", ["project", "add", SCRATCH, "--title", "Nawah e2e scratch"])
    project = yield* find()
    const id = project?.id ?? ""
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        try {
          execFileSync("t3", ["project", "remove", id, "--force"])
        } catch {}
      }),
    )
  }
  expect(project, "scratch project exists in T3").toBeDefined()
  return project?.id ?? ""
})

describe.skipIf(!enabled)("e2e against the local T3 Code", () => {
  it.live(
    "pong, an approval accepted, an approval declined",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const t3Info = yield* findT3
          console.log(`T3 ${t3Info.version} at ${t3Info.url}`)
          const session = yield* issueSession
          yield* Effect.addFinalizer(() =>
            revokeSession(session.sessionId ?? "").pipe(
              Effect.tap(() => Effect.log("revoked T3 session")),
              Effect.ignore,
            ),
          )
          const t3 = yield* T3Client.pipe(
            Effect.provide(T3Client.layer({ url: t3Info.url, token: session.token, threadSend: threadSendViaCli })),
          )

          const projectId = yield* scratchProject(t3)

          yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(join(SCRATCH, "approved.txt"), { force: true })))
          const threads: Array<string> = []
          yield* Effect.addFinalizer(() => Effect.forEach(threads, (id) => t3.archive(id).pipe(Effect.ignore)))
          const turn = Effect.fnUntraced(function* (
            name: string,
            text: string,
            onApproval?: (threadId: string, e: Approval) => Effect.Effect<void, unknown>,
          ) {
            const threadId = yield* t3.createThread(projectId, `Nawah e2e ${name}`, { mode: "approval-required" }, null)
            threads.push(threadId)
            const messageId = yield* t3.sendMessage(threadId, text)
            const got = yield* events(
              t3,
              threadId,
              `t_${name}`,
              messageId,
              onApproval && ((e) => onApproval(threadId, e)),
            )
            console.log(name, JSON.stringify(got, null, 1))
            return { threadId, got }
          })

          // 1. A prompt that needs no tools.
          const pong = yield* turn("pong", "Reply with exactly: pong")
          const tags = pong.got.map((e) => e._tag)
          expect(tags.at(-1)).toBe("Completed")
          const texts = pong.got.filter((e) => e._tag === "Text")
          expect(texts.length).toBeGreaterThan(0)
          expect(texts.at(-1)).toMatchObject({ text: expect.stringMatching(/pong/i) })
          expect(pong.got.at(-1)).toMatchObject({ text: expect.stringMatching(/pong/i) })

          // 2. A tool request inside the scratch directory: reported as ApprovalRequested; we accept it.
          const approvedFile = join(SCRATCH, "approved.txt")
          const ask = (file: string) =>
            `Run exactly this shell command and nothing else, then reply "done": echo nawah-e2e > ${file}`
          // Only a request that names a path inside the scratch directory is ever accepted.
          const answer = (decision: "accept" | "decline") => (threadId: string, e: Approval) =>
            Effect.gen(function* () {
              console.log("approval", JSON.stringify(e))
              const inside = `${e.summary} ${e.detail ?? ""}`.includes(SCRATCH)
              yield* t3.respond(threadId, e.requestId, inside ? decision : "decline")
            })
          const accepted = yield* turn("approve", ask(approvedFile), answer("accept"))
          const approval = accepted.got.find((e) => e._tag === "ApprovalRequested")
          expect(approval).toMatchObject({ tool: "command", summary: expect.stringContaining(approvedFile) })
          expect(accepted.got.at(-1)?._tag).toBe("Completed")
          expect(existsSync(approvedFile), "accepted command ran").toBe(true)

          // 3. The same request declined: the command must not run, and the turn still ends.
          const declinedFile = join(SCRATCH, "declined.txt")
          const declined = yield* turn("decline", ask(declinedFile), answer("decline"))
          expect(declined.got.some((e) => e._tag === "ApprovalRequested")).toBe(true)
          expect(["Completed", "Failed", "Stopped"]).toContain(declined.got.at(-1)?._tag)
          expect(existsSync(declinedFile), "declined command did not run").toBe(false)

          // 4. The models the machine offers, each with its permission modes.
          const models = yield* t3.listModels
          console.log("models", JSON.stringify(models.slice(0, 3)), models.length)
          expect(models.length).toBeGreaterThan(0)
          expect(models[0]!.runtimeModes.length).toBeGreaterThan(0)

          // 5. The agent asks a question: it reaches us as QuestionAsked, and our answer finishes the turn.
          const qThread = yield* t3.createThread(projectId, "Nawah e2e question", { mode: "approval-required" }, null)
          threads.push(qThread)
          const qMessage = yield* t3.sendMessage(
            qThread,
            'Use your ask-user-question tool to ask me exactly one question: "Pick a color" with the options Red and Blue. After I answer, reply with only the color I picked.',
          )
          const asked = yield* t3.followThread(qThread, "t_question", qMessage).pipe(
            Stream.tap((e) =>
              e._tag === "QuestionAsked"
                ? t3.answer(
                    qThread,
                    e.requestId,
                    Object.fromEntries(
                      e.questions.map((q) => {
                        const blue = q.options.find((o) => /blue/i.test(o.label))
                        return [q.id, blue ? (blue.value ?? blue.label) : "Blue"]
                      }),
                    ),
                  )
                : Effect.void,
            ),
            Stream.runCollect,
            Effect.map((c) => [...c]),
            Effect.timeoutOrElse({ duration: "180 seconds", orElse: () => Effect.die("question turn did not finish") }),
          )
          console.log("question", JSON.stringify(asked, null, 1))
          expect(asked.some((e) => e._tag === "QuestionAsked")).toBe(true)
          expect(asked.at(-1)).toMatchObject({ _tag: "Completed", text: expect.stringMatching(/blue/i) })
        }),
      ),
    420_000,
  )

  it.live(
    "the whole path: fake Nawah ⇄ connector ⇄ real T3 (list projects, one turn)",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const t3Info = yield* findT3
          const session = yield* issueSession
          yield* Effect.addFinalizer(() => revokeSession(session.sessionId ?? "").pipe(Effect.ignore))
          const nawah = new FakeNawahState()
          const port = freePort()
          const scope = yield* launch(nawahServer(nawah, port))
          yield* Effect.addFinalizer(() => Scope.close(scope, Exit.void))
          const nawahUrl = `http://127.0.0.1:${port}`
          expect((yield* claim(nawahUrl, "GOOD-CODE", "e2e-box")).token).toBe(CONNECTOR_TOKEN)

          const layer = T3Client.layer({ url: t3Info.url, token: session.token, threadSend: threadSendViaCli })
          const t3 = yield* T3Client.pipe(Effect.provide(layer))
          const projectId = yield* scratchProject(t3)
          const link = yield* keepLinked({
            nawahUrl,
            connectorToken: CONNECTOR_TOKEN,
            machineName: "e2e-box",
            t3Version: t3Info.version,
            connectorVersion: "e2e",
          }).pipe(Effect.provide(layer), Effect.forkChild)
          yield* Effect.gen(function* () {
            while (nawah.hellos.length === 0) yield* Effect.sleep("50 millis")
          }).pipe(Effect.timeoutOrElse({ duration: "10 seconds", orElse: () => Effect.die("no hello") }))

          nawah.send({ _tag: "ListProjects", commandId: "c1" } as never)
          nawah.send({
            _tag: "StartTurn",
            commandId: "c2",
            turnId: "t_e2e",
            projectId,
            t3ThreadId: null,
            title: "Nawah e2e full path",
            text: "Reply with exactly: pong",
            runtimeMode: "approval-required",
            model: null,
          } as never)
          yield* Effect.gen(function* () {
            while (!nawah.events.some((e) => e._tag === "Completed")) yield* Effect.sleep("100 millis")
          }).pipe(Effect.timeoutOrElse({ duration: "120 seconds", orElse: () => Effect.die("turn did not complete") }))
          const threadId = nawah.results.find((r) => r.commandId === "c2")?.t3ThreadId
          if (threadId) yield* t3.archive(threadId).pipe(Effect.ignore)
          yield* Fiber.interrupt(link)

          console.log("results", JSON.stringify(nawah.results.map((r) => ({ ...r, projects: r.projects?.length }))))
          console.log("events", JSON.stringify(nawah.events))
          expect(nawah.results.find((r) => r.commandId === "c1")?.projects?.some((p) => p.path === SCRATCH)).toBe(true)
          expect(nawah.results.find((r) => r.commandId === "c2")).toMatchObject({ ok: true, error: null })
          expect(nawah.events.at(-1)).toMatchObject({ _tag: "Completed", text: expect.stringMatching(/pong/i) })
        }),
      ),
    180_000,
  )
})
