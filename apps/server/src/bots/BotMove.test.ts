import { it } from "@effect/vitest"
import {
  CAPABILITY_BOT_RECIPES,
  type BotId,
  type LiveEvent,
  type PersonId,
  type SessionId,
  type TurnEvent,
  type TurnId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import {
  as as asBots,
  botStatus,
  botWorld,
  everything,
  fakeConnector,
  makeConnector,
  setCapabilities,
  turnStates,
  until,
  waitFor,
} from "../../test/bots.ts"
import { listen, person, send, TestApp } from "../../test/support.ts"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { automationHandlers } from "../rpc/automationHandlers.ts"
import { ApprovalService } from "./ApprovalService.ts"
import { BotPlaces } from "./BotPlaces.ts"

const as = (personId: PersonId) =>
  Effect.gen(function* () {
    const agent = yield* automationHandlers.pipe(
      Effect.provideService(CurrentPerson, { personId, sessionId: "test" as SessionId }),
    )
    return { ...agent, ...(yield* asBots(personId)) }
  })

type World = Effect.Success<ReturnType<typeof botWorld>>

const failed = <A, E extends { _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(self), (e) => e._tag)
const done = (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text: "ok" })
const botEvents = (seen: ReadonlyArray<LiveEvent>) =>
  seen.flatMap((e) => (e._tag === "BotStatusChanged" && e.bot ? [e.bot] : []))

/** The owner's second computer, online. */
const secondComputer = (w: World) =>
  Effect.gen(function* () {
    const { connectorId } = yield* makeConnector(w.owner)
    return yield* fakeConnector(connectorId)
  })

/** Sends to the Bot Chat and finishes the turn on `fake`. */
const turnOn = (w: World, fake: World["fake"], body: string) =>
  Effect.gen(function* () {
    const before = fake.starts().length
    yield* send(w.owner.id, w.chat.id, body)
    yield* until(
      () => fake.starts().length,
      (n) => n === before + 1,
    )
    yield* waitThread(w.bot.id)
    yield* fake.emit(w.bot.id, done)
    yield* waitFor(turnStates(w.bot.id), (s) => s.at(-1) === "completed")
    return fake.starts().at(-1)!
  })
const waitThread = (botId: BotId) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    waitFor(
      sql<{
        t: string | null
      }>`SELECT t3_thread_id AS t FROM bot_turns WHERE bot_id = ${botId} ORDER BY id DESC LIMIT 1`,
      (r) => r[0]?.t != null,
    ),
  )

const single = { runtimeMode: "auto", model: null, chatMode: "single" } as const

it.layer(TestApp, { timeout: 120_000 })("Moving a Bot, its own folder and live changes", (it) => {
  it.effect("a move is the owner's, to a computer and project of theirs", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const mallory = yield* person("mallory")
      const theirs = yield* makeConnector(mallory)
      const next = yield* secondComputer(w)
      const owner = yield* as(w.owner.id)
      const to = { botId: w.bot.id, connectorId: next.connectorId, t3ProjectId: "proj-1" as never }
      expect(yield* failed((yield* as(mallory.id))["bots.move"](to))).toBe("Forbidden")
      expect(yield* failed(owner["bots.move"]({ ...to, connectorId: theirs.connectorId }))).toBe("Forbidden")
      expect(yield* failed(owner["bots.move"]({ ...to, t3ProjectId: "nope" as never }))).toBe("NotFound")
      expect(yield* failed(owner["bots.move"]({ ...to, t3ProjectId: null }))).toBe("Invalid")
      yield* (yield* ConnectorService).revoke(w.owner.id, next.connectorId)
      expect(yield* failed(owner["bots.move"](to))).toBe("NotFound")
    }),
  )

  it.effect("the running turn stops on the old computer, the waiting one runs on the new, in a new T3 thread", () =>
    Effect.gen(function* () {
      const w = yield* botWorld("mention", single)
      const next = yield* secondComputer(w)
      yield* turnOn(w, w.fake, "remember the blue door")
      yield* send(w.owner.id, w.chat.id, "running")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
      yield* waitThread(w.bot.id)
      yield* send(w.owner.id, w.chat.id, "waiting")
      yield* waitFor(turnStates(w.bot.id), (s) => s.at(-1) === "queued")

      const { bot: moved } = yield* (yield* as(w.owner.id))["bots.move"]({
        botId: w.bot.id,
        connectorId: next.connectorId,
        t3ProjectId: "proj-2" as never,
      })
      expect(moved).toMatchObject({ connectorId: next.connectorId, t3ProjectName: "Project Two", ownFolder: false })
      yield* until(
        () => next.starts().length,
        (n) => n === 1,
      )
      expect(next.starts()[0]).toMatchObject({ projectId: "proj-2", t3ThreadId: null })
      expect(next.starts()[0]!.text).toContain("remember the blue door")
      yield* until(
        () => w.fake.commands.filter((c) => c._tag === "Stop").length,
        (n) => n === 1,
      )
      expect(w.fake.starts()).toHaveLength(2)
      expect(yield* turnStates(w.bot.id)).toMatchObject(["completed", "stopped", expect.any(String)])
      yield* waitThread(w.bot.id)
      yield* next.emit(w.bot.id, done)
      yield* waitFor(turnStates(w.bot.id), (s) => s.at(-1) === "completed")
      // The new thread goes on from here.
      expect((yield* turnOn(w, next, "again")).t3ThreadId).not.toBeNull()

      // The old computer says nothing about the Bot any more.
      yield* w.fake.drop
      expect((yield* botStatus(w.bot.id)).state).toBe("idle")
    }),
  )

  it.effect("another project on the same computer starts a new T3 thread too", () =>
    Effect.gen(function* () {
      const w = yield* botWorld("mention", single)
      yield* turnOn(w, w.fake, "first words")
      const owner = yield* as(w.owner.id)
      const to = { botId: w.bot.id, connectorId: w.connectorId }
      // Already there: nothing starts over.
      yield* owner["bots.move"]({ ...to, t3ProjectId: "proj-1" as never })
      expect((yield* turnOn(w, w.fake, "second")).t3ThreadId).not.toBeNull()
      yield* owner["bots.move"]({ ...to, t3ProjectId: "proj-2" as never })
      const start = yield* turnOn(w, w.fake, "third")
      expect(start).toMatchObject({ projectId: "proj-2", t3ThreadId: null })
      expect(start.text).toContain("first words")
    }),
  )

  it.effect("the old computer may be off; a model the new one lacks goes back to the default", () =>
    Effect.gen(function* () {
      const model = { instanceId: "claudeAgent", model: "claude-opus-5-5" }
      const w = yield* botWorld("mention", { runtimeMode: "auto", model })
      const next = yield* secondComputer(w)
      yield* w.fake.drop
      yield* send(w.owner.id, w.chat.id, "waits")
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "queued")
      const owner = yield* as(w.owner.id)
      const to = { botId: w.bot.id, connectorId: next.connectorId, t3ProjectId: "proj-1" as never }
      next.config.model = "other"
      expect((yield* owner["bots.move"](to)).bot.model).toBeNull()
      yield* until(
        () => next.starts().length,
        (n) => n === 1,
      )
      expect(next.starts()[0]!.model).toBeNull()
    }),
  )

  it.effect("a Bot in its own folder: empty names on the wire, a null project and its handle for the computer", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const owner = yield* as(w.owner.id)
      const input = {
        connectorId: w.connectorId,
        t3ProjectId: null,
        handle: `own_${Math.random().toString(36).slice(2, 7)}`,
        displayName: "Own",
        replyIn: "mention",
        runtimeMode: "auto",
        model: null,
      } as const
      expect(yield* failed(owner["bots.create"](input))).toBe("Invalid")
      yield* setCapabilities(w.connectorId, [CAPABILITY_BOT_RECIPES])
      const bot = yield* owner["bots.create"](input)
      expect(bot).toMatchObject({ t3ProjectId: "", t3ProjectName: "", ownFolder: true, gatesFollowMode: true })
      const chat = yield* owner["bots.openChat"]({ botId: bot.id })
      yield* send(w.owner.id, chat.id, "hi")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      expect(w.fake.starts()[0]).toMatchObject({ projectId: null, botHandle: bot.handle })
    }),
  )

  it.effect("a patch changes only its keys, and everyone's copy follows without the owner's fields", () =>
    Effect.gen(function* () {
      const w = yield* botWorld("mention", { runtimeMode: "full-access", model: null })
      const ben = yield* person("ben")
      const groups = yield* GroupService
      const { group } = yield* groups.create(w.owner.id, "Team", "general", [ben.id])
      yield* groups.addBot(w.owner.id, group.id, w.bot.id)
      const mine = yield* listen(w.owner.id)
      const theirs = yield* listen(ben.id)
      const owner = yield* as(w.owner.id)
      yield* owner["bots.update"]({ botId: w.bot.id, soul: "S" })
      const next = yield* owner["bots.update"]({ botId: w.bot.id, displayName: "Horse" })
      expect(next).toMatchObject({ displayName: "Horse", soul: "S", runtimeMode: "full-access", replyIn: "mention" })
      yield* until(
        () => botEvents(theirs).length,
        (n) => n === 2,
      )
      expect(botEvents(mine).at(-1)).toMatchObject({ displayName: "Horse", computerName: "test-box" })
      expect(botEvents(theirs).at(-1)).toMatchObject({ displayName: "Horse", computerName: null })
      const { conversationId } = (yield* groups.get(ben.id, group.id)).rooms[0]!.room
      yield* send(ben.id, conversationId, "hello")
      expect(JSON.stringify(yield* everything(ben, conversationId))).not.toContain("test-box")
    }),
  )

  it.effect("older apps still ask for runners: there are none", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const owner = yield* as(w.owner.id)
      expect(yield* owner["bots.myRunner"]()).toBeNull()
      expect(yield* failed(owner["bots.setRunner"]())).toBe("Invalid")
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("Modes, limits and rules", (it) => {
  /** What a current connector on Linux sends; `extra` null: what an older one does, with only the first line. */
  const request =
    (id: string, command = "ls", extra: { readonly shell?: "posix" } | null = { shell: "posix" }) =>
    (turnId: TurnId): TurnEvent => ({
      _tag: "ApprovalRequested",
      turnId,
      requestId: id as never,
      tool: "command",
      summary: command.split("\n")[0]!,
      detail: extra === null && command.includes("\n") ? command : null,
      ...(extra === null ? {} : { text: command, ...extra }),
    })

  /** A Full-access Bot in a room with ben (a member) and an admin. */
  const world = Effect.gen(function* () {
    const w = yield* botWorld("mention", { runtimeMode: "full-access", model: null })
    const groups = yield* GroupService
    const [admin, ben] = [yield* person("admin"), yield* person("ben")]
    const { group, room } = yield* groups.create(admin.id, "Team", "general", [w.owner.id, ben.id])
    const sql = yield* SqlClient.SqlClient
    yield* sql`INSERT INTO group_member_roles (group_id, member_id, role_id)
               SELECT ${group.id}, ${w.owner.id}, id FROM group_roles WHERE group_id = ${group.id} AND position = 1`
    yield* groups.addBot(w.owner.id, group.id, w.bot.id)
    const ask = (who: { id: string }, body = "go") =>
      Effect.gen(function* () {
        const before = w.fake.starts().length
        yield* send(who.id as never, room.conversationId, `@${w.bot.handle} ${body}`)
        yield* until(
          () => w.fake.starts().length,
          (n) => n === before + 1,
        )
        yield* waitThread(w.bot.id)
        return w.fake.starts().at(-1)!
      })
    const finish = Effect.andThen(
      w.fake.emit(w.bot.id, done),
      waitFor(turnStates(w.bot.id), (s) => s.at(-1) === "completed"),
    )
    const mode = (who: { id: string }) =>
      Effect.tap(
        Effect.map(ask(who), (s) => s.runtimeMode),
        () => finish,
      )
    return { ...w, admin, ben, group, room, ask, finish, mode }
  })

  it.effect("members stay at Ask until the owner raises them; an admin's limit holds for everyone", () =>
    Effect.gen(function* () {
      const w = yield* world
      const places = yield* BotPlaces
      expect([yield* w.mode(w.owner), yield* w.mode(w.ben)]).toEqual(["full-access", "approval-required"])

      const set = (who: typeof w.owner, patch: Parameters<typeof places.set>[3]) =>
        places.set(who.id, w.bot.id, w.group.id, patch)
      expect(yield* failed(set(w.ben, { memberMode: "full-access" }))).toBe("Forbidden")
      expect(yield* failed(set(w.admin, { memberMode: "full-access" }))).toBe("Forbidden")
      expect(yield* failed(places.list(w.ben.id, w.bot.id))).toBe("Forbidden")
      yield* set(w.owner, { memberMode: "full-access" })
      expect(yield* w.mode(w.ben)).toBe("full-access")

      yield* set(w.admin, { limitMode: "auto-accept-edits" })
      expect(yield* places.list(w.admin.id, w.bot.id)).toMatchObject([
        { groupName: "Team", mode: null, memberMode: "full-access", limitMode: "auto-accept-edits" },
      ])
      expect([yield* w.mode(w.owner), yield* w.mode(w.ben)]).toEqual(["auto-accept-edits", "auto-accept-edits"])

      // Leaving ends what the owner chose here, not the admins' limit.
      yield* (yield* GroupService).removeMember(w.admin.id, w.group.id, w.bot.id as never)
      expect(yield* failed(set(w.owner, { mode: "auto" }))).toBe("Invalid")
      yield* (yield* GroupService).addBot(w.owner.id, w.group.id, w.bot.id)
      expect(yield* places.list(w.owner.id, w.bot.id)).toMatchObject([
        { mode: null, memberMode: null, limitMode: "auto-accept-edits" },
      ])
    }),
  )

  it.effect("the mode is read when the turn starts, not when it is queued", () =>
    Effect.gen(function* () {
      const w = yield* world
      yield* w.ask(w.owner)
      yield* send(w.owner.id, w.room.conversationId, `@${w.bot.handle} next`)
      yield* waitFor(turnStates(w.bot.id), (s) => s.at(-1) === "queued")
      yield* (yield* as(w.owner.id))["bots.update"]({ botId: w.bot.id, runtimeMode: "approval-required" })
      yield* w.fake.emit(w.bot.id, done)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
      expect(w.fake.starts().map((s) => s.runtimeMode)).toEqual(["full-access", "approval-required"])
    }),
  )

  it.effect("an Auto limit is never passed by a provider without Auto: an older connector asks instead", () =>
    Effect.gen(function* () {
      const w = yield* world
      yield* (yield* BotPlaces).set(w.admin.id, w.bot.id, w.group.id, { limitMode: "auto" })
      const old = yield* w.ask(w.owner)
      expect(old.runtimeMode).toBe("approval-required")
      expect(old).not.toHaveProperty("limitMode")
      yield* w.finish
      yield* setCapabilities(w.connectorId, ["mode-limit"])
      expect(yield* w.ask(w.owner)).toMatchObject({ runtimeMode: "auto", limitMode: "auto" })
    }),
  )

  it.effect("a member's Auto never becomes Full access; the owner's own may", () =>
    Effect.gen(function* () {
      const w = yield* world
      yield* (yield* as(w.owner.id))["bots.update"]({ botId: w.bot.id, runtimeMode: "auto" })
      yield* (yield* BotPlaces).set(w.owner.id, w.bot.id, w.group.id, { memberMode: "auto" })
      const mine = yield* w.ask(w.owner)
      expect(mine.runtimeMode).toBe("auto")
      expect(mine).not.toHaveProperty("limitMode")
      yield* w.finish
      // A connector that can't be told whose turn it is would run it with Full access: it asks.
      const old = yield* w.ask(w.ben)
      expect(old.runtimeMode).toBe("approval-required")
      expect(old).not.toHaveProperty("limitMode")
      yield* w.finish
      yield* setCapabilities(w.connectorId, ["mode-limit"])
      expect(yield* w.ask(w.ben)).toMatchObject({ runtimeMode: "auto", limitMode: "auto" })
    }),
  )

  it.effect("the prompt asks only where the mode does; an approval says why it asked", () =>
    Effect.gen(function* () {
      const w = yield* world
      const approvals = yield* ApprovalService
      expect((yield* w.ask(w.owner)).text).not.toContain("approvals_request")
      yield* w.fake.emit(w.bot.id, request("r1"))
      expect(yield* waitFor(approvals.pending(w.owner.id), (p) => p.length === 1)).toMatchObject([
        { reason: "provider", similar: "ls" },
      ])
      yield* w.finish

      expect((yield* w.ask(w.ben)).text).toContain("Always ask your owner with approvals_request")
      yield* w.fake.emit(w.bot.id, request("r1b", "git status --short"))
      // Someone else's turn: no prefix rule, whoever sent the decision.
      const [theirs] = yield* waitFor(approvals.pending(w.owner.id), (p) => p.length === 1)
      expect(theirs).toMatchObject({ reason: "member-mode", similar: null })
      yield* w.finish

      yield* w.ask(w.owner)
      yield* w.fake.emit(w.bot.id, request("r2", "git status --short"))
      const [a] = yield* waitFor(approvals.pending(w.owner.id), (p) => p.length === 1)
      expect(a).toMatchObject({ reason: "provider", similar: "git status" })
      const owner = yield* as(w.owner.id)
      yield* owner["approvals.decide"]({ approvalId: a!.id, decision: "always-allow-similar" })
      expect(yield* approvals.rules(w.owner.id, w.bot.id)).toMatchObject([{ pattern: "git status", match: "prefix" }])

      // Another `git status` goes through; the same first line with more behind it doesn't.
      yield* w.fake.emit(w.bot.id, request("r3", "git status -b"))
      yield* until(
        () => w.fake.commands.filter((c) => c._tag === "Respond").length,
        (n) => n === 2,
      )
      yield* w.fake.emit(w.bot.id, request("r4", "git status\nrm -rf ~"))
      const [b] = yield* waitFor(approvals.pending(w.owner.id), (p) => p.length === 1)
      expect(b).toMatchObject({ similar: null })
      expect(yield* failed(owner["approvals.decide"]({ approvalId: b!.id, decision: "always-allow-similar" }))).toBe(
        "Invalid",
      )
      // "Always allow" keeps the whole command, not its first line.
      yield* owner["approvals.decide"]({ approvalId: b!.id, decision: "always-allow" })
      expect((yield* approvals.rules(w.owner.id, w.bot.id)).map((x) => x.pattern)).toEqual([
        "git status",
        "git status\nrm -rf ~",
      ])
    }),
  )

  it.effect("whose turn it is decides which rules answer", () =>
    Effect.gen(function* () {
      const w = yield* world
      const approvals = yield* ApprovalService
      const places = yield* BotPlaces
      yield* approvals.addRule(w.bot.id, "command", "git status", "prefix", w.owner.id)
      yield* approvals.addRule(w.bot.id, "command", "make it", "exact", w.owner.id)
      const answered = () => w.fake.commands.filter((c) => c._tag === "Respond").length
      let n = 0
      /** Did a rule answer, or was the owner asked? */
      const auto = (who: { id: string }, command: string, extra?: Parameters<typeof request>[2]) =>
        Effect.gen(function* () {
          yield* w.ask(who)
          const before = answered()
          yield* w.fake.emit(w.bot.id, request(`q${++n}`, command, extra))
          const pending = yield* approvals.pending(w.owner.id)
          if (pending.length === 0) yield* until(answered, (x) => x === before + 1)
          yield* w.finish
          return pending.length === 0
        })
      expect(yield* auto(w.owner, "git status -s")).toBe(true)
      expect(yield* auto(w.owner, "make it")).toBe(true)
      expect(yield* auto(w.ben, "git status -s")).toBe(false)
      expect(yield* auto(w.ben, "git status")).toBe(false)
      expect(yield* auto(w.ben, "make it")).toBe(true)
      // A computer that isn't known to have a POSIX shell.
      expect(yield* auto(w.owner, "git status -s", {})).toBe(false)
      // An older connector: a first line with more behind it.
      yield* approvals.addRule(w.bot.id, "command", "ls", "exact", w.owner.id)
      expect(yield* auto(w.owner, "ls", null)).toBe(true)
      expect(yield* auto(w.owner, "ls\nrm -rf ~", null)).toBe(false)

      // A Group's limit answers to no rule, also where the member's own mode is just as strict.
      yield* places.set(w.admin.id, w.bot.id, w.group.id, { limitMode: "approval-required" })
      for (const who of [w.owner, w.ben]) expect(yield* auto(who, "make it")).toBe(false)
      expect(yield* auto(w.owner, "git status -s")).toBe(false)
    }),
  )

  it.effect("what an older connector may have cut can't always be allowed", () =>
    Effect.gen(function* () {
      const w = yield* world
      const approvals = yield* ApprovalService
      yield* w.ask(w.owner)
      yield* w.fake.emit(w.bot.id, request("r", "ls\nrm -rf ~", null))
      const [a] = yield* waitFor(approvals.pending(w.owner.id), (p) => p.length === 1)
      const decide = (yield* as(w.owner.id))["approvals.decide"]
      expect(yield* failed(decide({ approvalId: a!.id, decision: "always-allow" }))).toBe("Invalid")
      expect(yield* decide({ approvalId: a!.id, decision: "allow-once" })).toMatchObject({ state: "allowed" })
      expect(yield* approvals.rules(w.owner.id, w.bot.id)).toEqual([])
    }),
  )

  it.effect("another project ends the prefix rules, another computer every rule", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const next = yield* secondComputer(w)
      const approvals = yield* ApprovalService
      yield* approvals.addRule(w.bot.id, "command", "git status", "prefix", w.owner.id)
      yield* approvals.addRule(w.bot.id, "command", "make it", "exact", w.owner.id)
      const move = (connectorId: typeof w.connectorId, t3ProjectId: string) =>
        Effect.flatMap(as(w.owner.id), (h) =>
          h["bots.move"]({ botId: w.bot.id, connectorId, t3ProjectId: t3ProjectId as never }),
        ).pipe(Effect.map((x) => x.removedRules))
      expect(yield* move(w.connectorId, "proj-1")).toBe(0)
      expect(yield* move(w.connectorId, "proj-2")).toBe(1)
      expect(yield* approvals.rules(w.owner.id, w.bot.id)).toMatchObject([{ pattern: "make it" }])
      expect(yield* move(next.connectorId, "proj-2")).toBe(1)
      expect(yield* approvals.rules(w.owner.id, w.bot.id)).toEqual([])
    }),
  )

  it.effect("gates follow the mode until one is set by hand", () =>
    Effect.gen(function* () {
      const w = yield* world
      const { gates } = w.bot
      const automations = yield* AutomationService
      const set = (change: Parameters<typeof automations.updateBot>[2]) =>
        automations.updateBot(w.owner.id, w.bot.id, change)
      // An older app sends every gate and says nothing about following: what it shows holds.
      const older = yield* set({ gates: { ...gates, proactivePost: "always" } })
      expect(older).toMatchObject({ gatesFollowMode: false, gates: { promise: "always", proactivePost: "always" } })
      expect((yield* w.ask(w.owner)).text).toContain("before promising a date")
      yield* w.finish
      expect(yield* set({ gatesFollowMode: true })).toMatchObject({ gatesFollowMode: true, gates: older.gates })
      expect(yield* set({ gates, gatesFollowMode: true })).toMatchObject({ gatesFollowMode: true, gates })
      expect(yield* set({ initiative: "off" })).toMatchObject({ gatesFollowMode: true })
    }),
  )
})
