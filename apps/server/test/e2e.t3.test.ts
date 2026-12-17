import { execFileSync, spawn, type ChildProcess } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { AuthService } from "../src/auth/AuthService.ts"
import { connect, type Client } from "../scripts/client.ts"
import { Server, baseUrl } from "./httpServer.ts"

/**
 * Opt-in: Nawah server + the real `nawah-connector` process + the real local T3 Code.
 * `NAWAH_E2E_T3=1 bun --bun vitest run test/e2e.t3.test.ts`
 *
 * Everything happens in the scratch project ~/work/nawah-e2e/project. The connector gets its own config
 * file (the owner's is untouched). An approval is only ever allowed when its request names a path inside
 * the scratch directory. On the way out: the connector is revoked in Nawah (it must delete its config and
 * exit), the T3 session it issued is revoked, and a project this test added to T3 is removed with its threads.
 */
const SCRATCH = join(homedir(), "work", "nawah-e2e", "project")
const enabled = process.env["NAWAH_E2E_T3"] === "1"
const CONNECTOR_BIN = new URL("../../../packages/connector/src/bin.ts", import.meta.url).pathname

const sleep = (ms: number) => Effect.promise(() => Bun.sleep(ms))

/** Polls up to `seconds`; fails with `what` when it doesn't hold. */
const waitFor = <A>(what: string, seconds: number, read: Effect.Effect<A, unknown>, ok: (a: A) => boolean) =>
  Effect.gen(function* () {
    const until = Date.now() + seconds * 1000
    while (true) {
      const a = yield* read
      if (ok(a)) return a
      if (Date.now() > until) return yield* Effect.die(`timed out after ${seconds} s waiting for ${what}`)
      yield* sleep(500)
    }
  })

const t3 = (...args: Array<string>) => execFileSync("t3", args, { encoding: "utf8" })

describe.skipIf(!enabled)("e2e: Nawah server, the real connector, the real local T3", () => {
  it.live(
    "a Bot answers pong, and a command is approved from Nawah",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const url = yield* baseUrl
          const work = mkdtempSync(join(tmpdir(), "nawah-e2e-"))
          const configPath = join(work, "connector.json")
          const log: Array<string> = []
          let proc: ChildProcess | undefined
          let t3SessionId: string | undefined
          let addedProject = false

          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              console.log("cleanup:")
              try {
                if (proc && proc.exitCode === null) proc.kill()
              } catch {}
              if (t3SessionId) {
                try {
                  t3("auth", "session", "revoke", t3SessionId)
                  console.log("  revoked the T3 session", t3SessionId)
                } catch (e) {
                  console.log("  could not revoke the T3 session:", String(e))
                }
              }
              if (addedProject) {
                try {
                  t3("project", "remove", SCRATCH, "--force")
                  console.log("  removed the scratch project (and its threads) from T3")
                } catch (e) {
                  console.log("  could not remove the scratch project:", String(e))
                }
              }
              rmSync(join(SCRATCH, "a.txt"), { force: true })
              rmSync(work, { recursive: true, force: true })
            }),
          )

          // The scratch project in T3, with one thread: a brand-new project can't start a turn.
          try {
            t3("thread", "list", "--project", SCRATCH, "--json")
          } catch {
            t3("project", "add", SCRATCH, "--title", "Nawah e2e scratch")
            addedProject = true
          }
          console.log(`scratch project ${addedProject ? "added to" : "already in"} T3`)
          t3("thread", "start", SCRATCH, "Reply with exactly: seed", "--title", "Nawah e2e seed", "--wait")

          // 1. Sign up, make a link, run the real connector against this server.
          const auth = yield* AuthService
          const handle = `e2e_${Math.random().toString(36).slice(2, 8)}`
          const session = yield* auth.signUp({
            email: `${handle}@example.com`,
            password: "correct horse",
            handle,
            displayName: "Ann",
          })
          const nawah: Client = yield* connect(url, session.token)
          const link = yield* nawah["connectors.createLink"]({})
          proc = spawn("bun", [CONNECTOR_BIN, "connect", url, link.code], {
            env: { ...process.env, NAWAH_CONNECTOR_CONFIG: configPath },
          })
          proc.stdout?.on("data", (d) => log.push(String(d)))
          proc.stderr?.on("data", (d) => log.push(String(d)))
          const connectors = yield* waitFor("the connector to appear online", 60, nawah["connectors.list"]({}), (l) =>
            l.some((c) => c.online),
          ).pipe(Effect.tapCause(() => Effect.sync(() => console.log("connector output:\n" + log.join("")))))
          const computer = connectors.find((c) => c.online)!
          console.log("connector online:", computer.name, `T3 ${computer.t3Version}`)
          t3SessionId = (JSON.parse(readFileSync(configPath, "utf8")) as { t3SessionId?: string }).t3SessionId
          expect(t3SessionId, "the connector saved the T3 session it issued").toBeDefined()

          // 2. A Bot on the scratch project.
          const project = (yield* nawah["connectors.projects"]({ connectorId: computer.id })).find(
            (p) => p.path === SCRATCH,
          )
          expect(project, "T3 lists the scratch project").toBeDefined()
          const bot = yield* nawah["bots.create"]({
            connectorId: computer.id,
            t3ProjectId: project!.id,
            handle: `e2ebot_${handle.slice(4)}`,
            displayName: "E2E",
            replyIn: "mention",
            runtimeMode: "auto",
            model: null,
          })
          const chat = yield* nawah["bots.openChat"]({ botId: bot.id })
          const say = (body: string) =>
            nawah["messages.send"]({
              conversationId: chat.id,
              body,
              clientId: `e2e-${Math.random().toString(36).slice(2, 10)}`,
              threadRootId: null,
              alsoSentToRoom: false,
            })
          const replies = () =>
            nawah["messages.list"]({ conversationId: chat.id, beforeSeq: null, limit: 50 }).pipe(
              Effect.map((ms) => ms.filter((m) => m.kind === "bot-reply")),
            )

          // 3. DM "pong".
          yield* say("Reply with exactly: pong")
          const first = yield* waitFor("the pong reply", 180, replies(), (r) => r.length === 1 && !r[0]!.streaming)
          console.log("reply 1:", JSON.stringify(first[0]!.body))
          expect(first[0]!.body.trim()).toMatch(/pong$/i)
          expect((yield* nawah["bots.list"]({}))[0]!.status.state).toBe("idle")

          // 4. A command that needs approval: allowed once, from Nawah, only inside the scratch directory.
          const target = join(SCRATCH, "a.txt")
          yield* say(`Run exactly this shell command and nothing else, then reply "done": echo hi > ${target}`)
          const [approval] = yield* waitFor("the approval", 180, nawah["approvals.pending"]({}), (p) => p.length > 0)
          console.log("approval:", JSON.stringify(approval))
          const inside = `${approval!.summary} ${approval!.detail ?? ""}`.includes(SCRATCH)
          if (!inside) {
            yield* nawah["approvals.decide"]({ approvalId: approval!.id, decision: "deny" })
            return yield* Effect.die(`the Bot asked for something outside the scratch directory: ${approval!.summary}`)
          }
          expect(approval).toMatchObject({ botId: bot.id, tool: "command", state: "pending" })
          expect((yield* nawah["bots.list"]({}))[0]!.status.state).toBe("needs-you")
          const decided = yield* nawah["approvals.decide"]({ approvalId: approval!.id, decision: "allow-once" })
          expect(decided.state).toBe("allowed")

          const second = yield* waitFor("the second reply", 180, replies(), (r) => r.length === 2 && !r[1]!.streaming)
          console.log("reply 2:", JSON.stringify(second[1]!.body))
          expect(existsSync(target), "the approved command ran").toBe(true)
          expect(readFileSync(target, "utf8").trim()).toBe("hi")
          expect((yield* nawah["approvals.pending"]({})).length).toBe(0)
          const history = yield* nawah["threads.list"]({ rootMessageId: second[1]!.id, beforeSeq: null, limit: 50 })
          console.log(
            "steps:",
            history.replies.map((m) => m.body.split("\n")[0]),
          )
          expect(history.replies.length).toBeGreaterThan(0)
          expect((yield* nawah["bots.list"]({}))[0]!.status.state).toBe("idle")

          // 5. Revoke in Nawah: the connector is told, deletes its config and exits.
          yield* nawah["connectors.revoke"]({ connectorId: computer.id })
          yield* waitFor(
            "the connector to exit",
            30,
            Effect.sync(() => proc!.exitCode),
            (c) => c !== null,
          )
          expect(proc.exitCode, log.join("")).toBe(0)
          expect(existsSync(configPath), "the connector deleted its config").toBe(false)
          expect((yield* nawah["bots.list"]({}))[0]!.status.state).toBe("off")
          expect(yield* nawah["connectors.list"]({})).toEqual([])
        }),
      ).pipe(Effect.provide(Server)),
    600_000,
  )
})
