import { it } from "@effect/vitest"
import {
  BOT_TEMPLATES,
  CAPABILITY_BOT_RECIPES,
  type BotId,
  type PersonId,
  type RunsOn,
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
  everything,
  fakeConnector,
  makeConnector,
  turnStates,
  until,
  waitFor,
  promptBody,
} from "../../test/bots.ts"
import { flush, listen, person, send, TestApp } from "../../test/support.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { authenticate, handleMcp } from "../mcp/mcp.ts"
import { BotRunners } from "../permissions/BotRunners.ts"
import { ApprovalService } from "./ApprovalService.ts"
import { Bot } from "./Bot.ts"
import { BotService } from "./BotService.ts"

const done =
  (t: string) =>
  (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text: t })

const settle = (botId: BotId) =>
  Effect.flatMap(Bot.client, (client) =>
    client(botId).TurnEvent({ event: { _tag: "Text", turnId: "t_none" as TurnId, text: "" } }),
  ).pipe(Effect.orDie, Effect.andThen(flush))

/** The owner and a Bot in a room with ben, and ben's own computer (online, able to run recipes). */
const world = (runsOn: RunsOn) =>
  Effect.gen(function* () {
    const w = yield* botWorld()
    const groups = yield* GroupService
    const sql = yield* SqlClient.SqlClient
    const ben = yield* person("ben")
    const { group, room } = yield* groups.create(w.owner.id, "Team", "general", [ben.id])
    yield* groups.addBot(w.owner.id, group.id, w.bot.id)
    const mine = yield* makeConnector(ben)
    yield* sql`UPDATE connectors SET capabilities = ${JSON.stringify([CAPABILITY_BOT_RECIPES])}::jsonb WHERE id = ${mine.connectorId}`
    const benFake = yield* fakeConnector(mine.connectorId)
    yield* Effect.flatMap(BotService, (bots) =>
      bots.update(w.owner.id, w.bot.id, {
        displayName: w.bot.displayName,
        replyIn: w.bot.replyIn,
        runtimeMode: w.bot.runtimeMode,
        model: w.bot.model,
        runsOn,
        soul: "You are Pony.",
        instructions: "Be brief.",
      }),
    )
    const setup = (input: { projectId?: string | null; runtimeMode?: "full-access" | "approval-required" } = {}) =>
      Effect.flatMap(as(ben.id), (h) =>
        h["bots.setRunner"]({
          botId: w.bot.id,
          connectorId: mine.connectorId,
          projectId: (input.projectId ?? null) as never,
          model: null,
          runtimeMode: input.runtimeMode ?? "full-access",
        }),
      )
    return { ...w, ben, group, room, cid: room.conversationId, benConnector: mine, benFake, setup }
  })
type World = Effect.Success<ReturnType<typeof world>>

const ask = (w: World, who: { id: string }, text = "hello", opts: { threadRootId?: never } = {}) =>
  send(who.id as PersonId, w.cid, `@${w.bot.handle} ${text}`, opts)
const tag = <A, E extends { _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.flip(self).pipe(Effect.map((e) => e._tag))

it.layer(TestApp, { timeout: 120_000 })("Bot runners", (it) => {
  it.effect("setRunner: the Bot must run elsewhere, the computer be mine and recent, the project there", () =>
    Effect.gen(function* () {
      const w = yield* world("owner")
      const sql = yield* SqlClient.SqlClient
      const ben = yield* as(w.ben.id)
      const runner = {
        botId: w.bot.id,
        connectorId: w.benConnector.connectorId,
        projectId: null,
        model: null,
        runtimeMode: "full-access",
      } as const
      expect(yield* tag(ben["bots.setRunner"](runner))).toBe("Invalid") // runsOn owner
      yield* Effect.flatMap(BotService, (b) =>
        b.update(w.owner.id, w.bot.id, {
          displayName: "Pony",
          replyIn: "mention",
          runtimeMode: "auto",
          model: null,
          runsOn: "user-then-owner",
        }),
      )
      expect(yield* ben["bots.myRunner"]({ botId: w.bot.id })).toBeNull()

      // Someone else's computer, an unknown one, an old connector.
      expect(yield* tag(ben["bots.setRunner"]({ ...runner, connectorId: w.connectorId }))).toBe("Forbidden")
      expect(yield* tag(ben["bots.setRunner"]({ ...runner, connectorId: "k_nope" as never }))).toBe("NotFound")
      yield* sql`UPDATE connectors SET capabilities = '[]'::jsonb WHERE id = ${w.benConnector.connectorId}`
      const old = yield* Effect.flip(ben["bots.setRunner"](runner))
      expect(old).toMatchObject({ _tag: "Invalid", message: "Update nawah-connector on this computer" })
      yield* sql`UPDATE connectors SET capabilities = ${JSON.stringify([CAPABILITY_BOT_RECIPES])}::jsonb WHERE id = ${w.benConnector.connectorId}`

      // A project the computer doesn't have; the owner's own Bot; a person with no access.
      expect(yield* tag(ben["bots.setRunner"]({ ...runner, projectId: "nope" as never }))).toBe("Invalid")
      expect(yield* tag((yield* as(w.owner.id))["bots.setRunner"](runner))).toBe("Invalid")
      yield* sql`UPDATE bots SET use_access = 'owner' WHERE id = ${w.bot.id}`
      expect(yield* tag(ben["bots.setRunner"](runner))).toBe("Forbidden")
      yield* sql`UPDATE bots SET use_access = 'members' WHERE id = ${w.bot.id}`

      const own = yield* ben["bots.setRunner"](runner)
      expect(own).toMatchObject({
        botId: w.bot.id,
        t3ProjectId: null,
        t3ProjectName: null,
        runtimeMode: "full-access",
        online: true,
      })
      const picked = yield* ben["bots.setRunner"]({ ...runner, projectId: "proj-1" as never, runtimeMode: "auto" })
      expect(picked).toMatchObject({ t3ProjectId: "proj-1", t3ProjectName: "Project One", runtimeMode: "auto" })
      expect(yield* ben["bots.myRunner"]({ botId: w.bot.id })).toMatchObject({ t3ProjectName: "Project One" })
      // It is mine alone.
      expect(yield* (yield* as(w.owner.id))["bots.myRunner"]({ botId: w.bot.id })).toBeNull()
      yield* ben["bots.removeRunner"]({ botId: w.bot.id })
      expect(yield* ben["bots.myRunner"]({ botId: w.bot.id })).toBeNull()
    }),
  )

  it.effect("a turn from someone with a runner runs on their computer, with their mode and the recipe", () =>
    Effect.gen(function* () {
      const w = yield* world("user-then-owner")
      const sql = yield* SqlClient.SqlClient
      yield* w.setup()
      yield* ask(w, w.ben)
      yield* until(
        () => w.benFake.starts().length,
        (n) => n === 1,
      )
      expect(w.fake.starts()).toHaveLength(0)
      const start = w.benFake.starts()[0]!
      // No project picked: the Bot's own folder, named by its handle, with the recipe.
      expect(start).toMatchObject({
        projectId: null,
        botHandle: w.bot.handle,
        recipe: { version: 1, soul: "You are Pony.", instructions: "Be brief." },
        // Ben's own machine: no level cap ("approval-required" for a user), his mode.
        runtimeMode: "full-access",
      })
      const [turn] = yield* sql<{ connectorId: string; runnerPersonId: string | null }>`
        SELECT connector_id, runner_person_id FROM bot_turns WHERE bot_id = ${w.bot.id}`
      expect(turn).toEqual({ connectorId: w.benConnector.connectorId, runnerPersonId: w.ben.id })
      yield* w.benFake.emit(w.bot.id, done("hi"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")

      // The owner's own turn runs on the owner's computer, in the project they chose.
      yield* ask(w, w.owner, "mine")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      expect(w.fake.starts()[0]).toMatchObject({ projectId: "proj-1", runtimeMode: "auto" })
      expect(w.fake.starts()[0]!.botHandle).toBeUndefined()
    }),
  )

  it.effect("a runner turn that fails says so generically in the room: no paths or commands from their computer", () =>
    Effect.gen(function* () {
      const w = yield* world("user")
      yield* w.setup()
      yield* ask(w, w.ben)
      yield* until(
        () => w.benFake.starts().length,
        (n) => n === 1,
      )
      yield* w.benFake.emit(w.bot.id, (turnId) => ({
        _tag: "Failed",
        turnId,
        reason: "ENOENT /home/ben/secret/.env while running `rm -rf build`",
      }))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "failed")
      const reply = yield* waitFor(
        everything(w.ben, w.cid).pipe(Effect.map((ms) => ms.find((m) => m.kind === "bot-reply"))),
        (m) => m?.streaming === false,
      )
      expect(reply!.body).toBe("Failed: something went wrong.")

      // The same for a start that the connector refuses with its own words.
      w.benFake.config.startError = "cwd /home/ben/projects/private is not a git repo"
      yield* ask(w, w.ben, "again")
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "failed,failed")
      const replies = yield* waitFor(
        everything(w.ben, w.cid).pipe(Effect.map((ms) => ms.filter((m) => m.kind === "bot-reply"))),
        (ms) => ms.length === 2 && ms.every((m) => m.streaming === false),
      )
      expect(replies.map((m) => m.body)).not.toContainEqual(expect.stringContaining("/home/ben"))
      expect(replies.at(-1)!.body).toBe("Couldn't start this turn: T3 didn't start the turn")
    }),
  )

  it.effect("on ben's computer only ben's own words may read a file in: not the recipe, which is the owner's", () =>
    Effect.gen(function* () {
      const w = yield* world("user-then-owner")
      yield* w.setup()
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE bots SET soul = 'See @~/ben' WHERE id = ${w.bot.id}`
      yield* ask(w, w.ben, "read @~/mine")
      const [start] = yield* until(
        () => w.benFake.starts(),
        (all) => all.length === 1,
      )
      expect(start!.text).toContain("read @~/mine")
      expect(start!.recipe!.soul).toBe("See @ ~/ben")
    }),
  )

  it.effect("a project the person picked: that project, no folder", () =>
    Effect.gen(function* () {
      const w = yield* world("user")
      yield* w.setup({ projectId: "proj-1" })
      yield* ask(w, w.ben)
      yield* until(
        () => w.benFake.starts().length,
        (n) => n === 1,
      )
      expect(w.benFake.starts()[0]).toMatchObject({ projectId: "proj-1" })
      expect(w.benFake.starts()[0]!.botHandle).toBeUndefined()
    }),
  )

  it.effect("user-then-owner falls back to the owner's computer; user refuses with a button's ref", () =>
    Effect.gen(function* () {
      const w = yield* world("user-then-owner")
      yield* w.setup()
      yield* w.benFake.drop
      yield* ask(w, w.ben)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      expect(w.fake.starts()[0]).toMatchObject({ runtimeMode: "approval-required", projectId: "proj-1" })
      yield* w.fake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")

      yield* Effect.flatMap(BotService, (b) =>
        b.update(w.owner.id, w.bot.id, {
          displayName: "Pony",
          replyIn: "mention",
          runtimeMode: "auto",
          model: null,
          runsOn: "user",
        }),
      )
      // Offline runner under "user": nothing runs anywhere.
      yield* ask(w, w.ben, "again")
      yield* settle(w.bot.id)
      expect(w.fake.starts()).toHaveLength(1)
      const notice = (yield* everything(w.ben, w.cid)).find((m) => m.ref === "runner-setup")!
      expect(notice).toMatchObject({ kind: "system", authorId: w.bot.id })
      expect(notice.body).toBe(`Set up @${w.bot.handle} on your computer to use it`)
      // The owner is never asked to set up a runner.
      yield* ask(w, w.owner, "owner")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
    }),
  )

  it.effect("a turn that fell back to the owner's computer names the owner as the decider", () =>
    Effect.gen(function* () {
      const w = yield* world("user-then-owner")
      yield* w.setup()
      yield* w.benFake.drop
      yield* ask(w, w.ben)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      yield* w.fake.emit(
        w.bot.id,
        (turnId) =>
          ({
            _tag: "ApprovalRequested",
            turnId,
            requestId: "r1" as T3RequestId,
            tool: "command",
            summary: "bun test",
            detail: null,
          }) as TurnEvent,
      )
      const owner = yield* as(w.owner.id)
      yield* waitFor(owner["approvals.pending"](), (p) => p.length === 1)
      const card = (yield* everything(w.ben, w.cid)).find((m) => m.kind === "approval")!
      expect(card.deciderId).toBe(w.owner.id)
    }),
  )

  it.effect("approvals of a turn on ben's computer are ben's: the owner can't answer; rules stay per pair", () =>
    Effect.gen(function* () {
      const w = yield* world("user-then-owner")
      const sql = yield* SqlClient.SqlClient
      yield* w.setup()
      const approvals = yield* ApprovalService
      const owner = yield* as(w.owner.id)
      const ben = yield* as(w.ben.id)
      const request = (id: string): TurnEvent =>
        ({
          _tag: "ApprovalRequested",
          turnId: "" as TurnId,
          requestId: id as T3RequestId,
          tool: "command",
          summary: "bun test",
          detail: null,
        }) as TurnEvent

      yield* ask(w, w.ben)
      yield* until(
        () => w.benFake.starts().length,
        (n) => n === 1,
      )
      yield* w.benFake.emit(w.bot.id, (turnId) => ({ ...request("r1"), turnId }) as TurnEvent)
      const [approval] = yield* waitFor(ben["approvals.pending"](), (p) => p.length === 1)
      expect(yield* owner["approvals.pending"]()).toEqual([])
      // The owner can't read it or decide it; ben can.
      expect(yield* tag(owner["approvals.get"]({ approvalId: approval!.id }))).toBe("Forbidden")
      expect(yield* tag(owner["approvals.decide"]({ approvalId: approval!.id, decision: "allow-once" }))).toBe(
        "Forbidden",
      )
      expect(yield* ben["approvals.get"]({ approvalId: approval!.id })).toMatchObject({ state: "pending" })
      // Everyone reading the card learns the decider: the asker, whose computer it runs on.
      const card = (yield* everything(w.owner, w.cid)).find((m) => m.kind === "approval")!
      expect(card.deciderId).toBe(w.ben.id)
      // The Inbox item is ben's, not the owner's.
      const inbox = yield* sql<{
        personId: string
      }>`SELECT person_id FROM inbox_items WHERE approval_id = ${approval!.id}`
      expect(inbox.map((i) => i.personId)).toEqual([w.ben.id])

      yield* ben["approvals.decide"]({ approvalId: approval!.id, decision: "always-allow" })
      // The answer reached ben's computer, not the owner's.
      expect(w.benFake.commands.some((c) => c._tag === "Respond")).toBe(true)
      expect(w.fake.commands.some((c) => c._tag === "Respond")).toBe(false)
      expect(
        yield* sql<{ personId: string | null }>`SELECT person_id FROM approval_rules WHERE bot_id = ${w.bot.id}`,
      ).toEqual([{ personId: w.ben.id }])
      expect(yield* approvals.rules(w.owner.id, w.bot.id)).toEqual([])
      expect(yield* ben["approvals.rules"]({ botId: w.bot.id })).toHaveLength(1)
      yield* w.benFake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")

      // ben's next turn: the same request goes through at once.
      yield* ask(w, w.ben, "again")
      yield* until(
        () => w.benFake.starts().length,
        (n) => n === 2,
      )
      yield* w.benFake.emit(w.bot.id, (turnId) => ({ ...request("r2"), turnId }) as TurnEvent)
      yield* waitFor(
        Effect.sync(() => w.benFake.commands.filter((c) => c._tag === "Respond").length),
        (n) => n === 2,
      )
      expect(yield* ben["approvals.pending"]()).toEqual([])
      yield* w.benFake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.length === 2 && s.at(-1) === "completed")

      // The owner's own turn: ben's rule doesn't apply, so the same request asks the owner.
      yield* ask(w, w.owner, "mine")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      yield* w.fake.emit(w.bot.id, (turnId) => ({ ...request("r3"), turnId }) as TurnEvent)
      const [ownerApproval] = yield* waitFor(owner["approvals.pending"](), (p) => p.length === 1)
      // The owner's turn, and a turn that fell back to the owner's computer, name the owner.
      expect(
        (yield* everything(w.ben, w.cid)).filter((m) => m.kind === "approval" && m.ref === ownerApproval!.id)[0]!
          .deciderId,
      ).toBe(w.owner.id)
      expect(yield* tag(ben["approvals.decide"]({ approvalId: ownerApproval!.id, decision: "allow-once" }))).toBe(
        "Forbidden",
      )
      // Ben can remove his rule; the owner can't remove it.
      const [rule] = yield* ben["approvals.rules"]({ botId: w.bot.id })
      expect(yield* tag(owner["approvals.removeRule"]({ ruleId: rule!.id }))).toBe("Forbidden")
      yield* ben["approvals.removeRule"]({ ruleId: rule!.id })
    }),
  )

  it.effect("steps and status of a turn on ben's computer are ben's; the owner sees the Bot as idle", () =>
    Effect.gen(function* () {
      const w = yield* world("user-then-owner")
      yield* w.setup()
      const ownerSeen = yield* listen(w.owner.id)
      const benSeen = yield* listen(w.ben.id)
      yield* ask(w, w.ben)
      yield* until(
        () => w.benFake.starts().length,
        (n) => n === 1,
      )
      yield* w.benFake.emit(w.bot.id, (turnId) => ({
        _tag: "Step",
        turnId,
        step: { kind: "command", title: "bun test", detail: null },
      }))
      yield* w.benFake.emit(w.bot.id, (turnId) => ({
        _tag: "Todos",
        turnId,
        items: [{ text: "run tests", status: "running" }],
      }))
      yield* settle(w.bot.id)
      expect((yield* everything(w.ben, w.cid)).filter((m) => m.kind === "bot-step")).toEqual([])
      expect(benSeen.filter((e) => e._tag === "BotStep" || e._tag === "BotTodos").map((e) => e._tag)).toEqual([
        "BotStep",
        "BotTodos",
      ])
      expect(ownerSeen.filter((e) => e._tag === "BotStep" || e._tag === "BotTodos")).toEqual([])
      // The Bot's own status is the owner's computer: idle. Ben's runner is working.
      expect((yield* botStatus(w.bot.id)).state).toBe("idle")
      expect(ownerSeen.some((e) => e._tag === "BotStatusChanged" && e.status.state === "working")).toBe(false)
      expect(
        benSeen
          .filter((e) => e._tag === "RunnerStatusChanged")
          .map((e) => (e as never as { status: { state: string } }).status.state),
      ).toContain("working")
      yield* w.benFake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")
      yield* settle(w.bot.id)
      const last = benSeen.filter((e) => e._tag === "RunnerStatusChanged").at(-1) as never as {
        status: { state: string }
      }
      expect(last.status.state).toBe("idle")
    }),
  )

  it.effect("a Nawah thread that continues on another computer starts a new T3 thread with the last messages", () =>
    Effect.gen(function* () {
      const w = yield* world("user-then-owner")
      yield* w.setup()
      const first = yield* ask(w, w.owner, "start here")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      const sql = yield* SqlClient.SqlClient
      yield* waitFor(
        sql<{ t3ThreadId: string | null }>`SELECT t3_thread_id FROM bot_turns WHERE bot_id = ${w.bot.id}`,
        (r) => r[0]?.t3ThreadId != null,
      )
      yield* w.fake.emit(w.bot.id, done("owner answer"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")
      const ownerThread = w.fake.starts()[0]!

      // Ben continues in the same thread: his computer has no T3 thread for it, so it gets one with the context.
      yield* send(w.ben.id, w.cid, `@${w.bot.handle} and now me`, { threadRootId: first.id })
      yield* until(
        () => w.benFake.starts().length,
        (n) => n === 1,
      )
      const onBen = w.benFake.starts()[0]!
      expect(onBen.t3ThreadId).toBeNull()
      expect(onBen.text).toContain("start here")
      expect(onBen.text).toContain("owner answer")
      expect(promptBody(onBen.text).endsWith(`ben: @${w.bot.handle} and now me`)).toBe(true)
      yield* waitFor(
        sql<{ t3ThreadId: string | null }>`SELECT t3_thread_id FROM bot_turns WHERE runner_person_id IS NOT NULL`,
        (r) => r[0]?.t3ThreadId != null,
      )
      yield* w.benFake.emit(w.bot.id, done("ben answer"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.length === 2 && s.at(-1) === "completed")

      // Ben again: the thread lives on his computer, so it is reused there.
      yield* send(w.ben.id, w.cid, `@${w.bot.handle} once more`, { threadRootId: first.id })
      yield* until(
        () => w.benFake.starts().length,
        (n) => n === 2,
      )
      expect(w.benFake.starts()[1]!.t3ThreadId).not.toBeNull()
      expect(w.benFake.starts()[1]!.t3ThreadId).toBe("t3-thread-1")
      yield* w.benFake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.length === 3 && s.at(-1) === "completed")

      // Back to the owner's computer: ben's was the latest, so a new thread there too (not the owner's old one).
      yield* send(w.owner.id, w.cid, `@${w.bot.handle} back to me`, { threadRootId: first.id })
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
      expect(w.fake.starts()[1]!.t3ThreadId).toBeNull()
      expect(w.fake.starts()[1]!.text).toContain("once more")
      expect(ownerThread.t3ThreadId).toBeNull()
    }),
  )

  it.effect("MCP from ben's computer acts with ben's level and scope; no other computer can", () =>
    Effect.gen(function* () {
      const w = yield* world("user-then-owner")
      const sql = yield* SqlClient.SqlClient
      yield* w.setup()
      yield* ask(w, w.ben, "who is here?")
      yield* until(
        () => w.benFake.starts().length,
        (n) => n === 1,
      )
      const [row] = yield* waitFor(
        sql<{ t3ThreadId: string | null }>`SELECT t3_thread_id FROM bot_turns WHERE bot_id = ${w.bot.id}`,
        (r) => r[0]?.t3ThreadId != null,
      )
      const t3 = row!.t3ThreadId!
      let ids = 0
      const rpc = (token: string, method: string, params?: Record<string, unknown>) =>
        Effect.gen(function* () {
          const auth = yield* authenticate(token, t3, false)
          if (!auth) return null
          return (yield* handleMcp(auth.thread, { jsonrpc: "2.0", id: ++ids, method, params })) as {
            result?: { tools?: Array<{ name: string }>; content?: Array<{ text: string }>; isError?: boolean }
          }
        })
      // The owner's computer shares no turn with that T3 thread id: it is not this Bot's thread there.
      const elsewhere = yield* rpc(w.token, "tools/list")
      expect(elsewhere?.result?.tools).toEqual([])
      const here = yield* rpc(w.benConnector.token, "tools/list")
      const names = here?.result?.tools?.map((t) => t.name) ?? []
      expect(names).toContain("messages_send")
      // Ben is a `user`: read and send only.
      expect(names).not.toContain("groups_createInvite")
      expect(names).not.toContain("polls_vote")
      // And only his conversation: the owner's Bot Chat is outside it.
      const outside = yield* rpc(w.benConnector.token, "tools/call", {
        name: "messages_list",
        arguments: { conversationId: w.chat.id, beforeSeq: null, limit: 20 },
      })
      expect(outside?.result?.isError).toBe(true)
      expect(outside?.result?.content?.[0]?.text).toMatch(/someone other than your owner/)
    }),
  )

  it.effect(
    "stop: the owner and the asker may, a stranger may not; Activity shows the turn as ben's, summary only",
    () =>
      Effect.gen(function* () {
        const w = yield* world("user-then-owner")
        yield* w.setup()
        const dan = yield* person("dan")
        yield* ask(w, w.ben)
        yield* until(
          () => w.benFake.starts().length,
          (n) => n === 1,
        )
        const sql = yield* SqlClient.SqlClient
        const [turn] = yield* sql<{ id: string }>`SELECT id FROM bot_turns WHERE bot_id = ${w.bot.id}`
        expect(yield* tag((yield* as(dan.id))["bots.stop"]({ botId: w.bot.id, turnId: turn!.id as TurnId }))).toBe(
          "Forbidden",
        )
        yield* waitFor(
          sql<{ t3ThreadId: string | null }>`SELECT t3_thread_id FROM bot_turns WHERE bot_id = ${w.bot.id}`,
          (r) => r[0]?.t3ThreadId != null,
        )
        const activity = yield* (yield* as(w.owner.id))["bots.activity"]({ botId: w.bot.id, before: null, limit: 10 })
        expect(activity).toMatchObject([{ personId: w.ben.id, ranOn: "asker", t3ThreadId: null }])
        yield* (yield* as(w.ben.id))["bots.stop"]({ botId: w.bot.id, turnId: turn!.id as TurnId })
        yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "stopped")
      }),
  )

  it.effect("a revoked computer takes its runners with it; hello keeps the capabilities", () =>
    Effect.gen(function* () {
      const w = yield* world("user-then-owner")
      const connectors = yield* ConnectorService
      const runners = yield* BotRunners
      yield* connectors.hello(w.benConnector.connectorId, "ben-laptop", "0.1.16", [CAPABILITY_BOT_RECIPES])
      expect((yield* connectors.list(w.ben.id))[0]).toMatchObject({ capabilities: [CAPABILITY_BOT_RECIPES] })
      // A connector from before runners says nothing: no capabilities, so no runner on it.
      yield* connectors.hello(w.benConnector.connectorId, "ben-laptop", "0.1.16")
      expect((yield* connectors.list(w.ben.id))[0]!.capabilities).toEqual([])
      yield* connectors.hello(w.benConnector.connectorId, "ben-laptop", "0.1.16", [CAPABILITY_BOT_RECIPES])
      yield* w.setup()
      expect(yield* runners.mine(w.ben.id, w.bot.id)).not.toBeNull()
      yield* connectors.revoke(w.ben.id, w.benConnector.connectorId)
      expect(yield* runners.mine(w.ben.id, w.bot.id)).toBeNull()
    }),
  )

  it.effect("the recipe: created with a template's values, its version rises only when it changes", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const bots = yield* BotService
      const coder = BOT_TEMPLATES.find((t) => t.id === "coder")!
      expect(new Set(BOT_TEMPLATES.map((t) => t.id)).size).toBe(BOT_TEMPLATES.length)
      expect(w.bot).toMatchObject({ soul: "", instructions: "", recipeVersion: 0, runsOn: "owner" })
      const made = yield* bots.create(w.owner.id, {
        connectorId: w.connectorId,
        t3ProjectId: "proj-1" as never,
        handle: `coder_${Math.random().toString(36).slice(2, 7)}`,
        displayName: "Coder",
        replyIn: "mention",
        chatMode: coder.chatMode,
        soul: coder.soul,
        instructions: coder.instructions,
        runtimeMode: coder.runtimeMode,
        model: null,
      })
      expect(made).toMatchObject({ soul: coder.soul, instructions: coder.instructions, recipeVersion: 1 })
      const change = { displayName: "Coder", replyIn: "mention", runtimeMode: coder.runtimeMode, model: null } as const
      expect((yield* bots.update(w.owner.id, made.id, { ...change, displayName: "Coder 2" })).recipeVersion).toBe(1)
      expect((yield* bots.update(w.owner.id, made.id, { ...change, soul: coder.soul })).recipeVersion).toBe(1)
      expect((yield* bots.update(w.owner.id, made.id, { ...change, soul: "New soul" })).recipeVersion).toBe(2)
      expect((yield* bots.update(w.owner.id, made.id, { ...change, instructions: "More" })).recipeVersion).toBe(3)
    }),
  )

  it.effect(
    "a Bot with no recipe sends none; one with a recipe on the owner's computer sends it for the first message",
    () =>
      Effect.gen(function* () {
        const w = yield* botWorld()
        yield* send(w.owner.id, w.chat.id, "hello")
        yield* until(
          () => w.fake.starts().length,
          (n) => n === 1,
        )
        expect(w.fake.starts()[0]!.recipe).toBeUndefined()
        yield* w.fake.emit(w.bot.id, done("ok"))
        yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")
        yield* Effect.flatMap(BotService, (b) =>
          b.update(w.owner.id, w.bot.id, {
            displayName: "Pony",
            replyIn: "mention",
            runtimeMode: "auto",
            model: null,
            soul: "S",
            instructions: "I",
          }),
        )
        yield* send(w.owner.id, w.chat.id, "again")
        yield* until(
          () => w.fake.starts().length,
          (n) => n === 2,
        )
        expect(w.fake.starts()[1]).toMatchObject({
          recipe: { version: 1, soul: "S", instructions: "I" },
          projectId: "proj-1",
        })
      }),
  )
})
