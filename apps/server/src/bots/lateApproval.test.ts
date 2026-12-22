import { it } from "@effect/vitest"
import {
  DEFAULT_LEVEL_CAPS,
  type ApprovalId,
  type AutomationDraft,
  type MessageId,
  type Person,
  type TurnId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { describe, expect } from "vitest"
import { fakeConnector, makeConnector, until, waitFor } from "../../test/bots.ts"
import { connect } from "../../test/connections.ts"
import { freshDatabaseUrl, makeTestApp, person, send, TestApp } from "../../test/support.ts"
import { done, teamWorld, turnRow, turnsOf, type TeamWorld } from "../../test/teams.ts"
import { schedulerRound } from "../automations/AutomationScheduler.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { OutsideInbox } from "../connections/OutsideInbox.ts"
import { Conversation } from "../conversations/Conversation.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { authenticate, findBotThread, handleMcp } from "../mcp/mcp.ts"
import { TeamRunService } from "../teams/TeamRunService.ts"
import { Bot } from "./Bot.ts"

// The owner answers an `approvals_request` after the tool stopped waiting: the Bot goes on in a new turn, which never
// has more power than the turn that asked.

let ids = 0
const mcp = (token: string, t3: string, method: string, params?: Record<string, unknown>) =>
  Effect.gen(function* () {
    const auth = yield* authenticate(token, t3, false)
    return (yield* handleMcp(auth!.thread, { jsonrpc: "2.0", id: ++ids, method, params })) as {
      result: { tools?: Array<{ name: string }>; content?: Array<{ text: string }>; isError?: boolean }
    }
  })
const tools = (token: string, t3: string) =>
  Effect.map(mcp(token, t3, "tools/list"), (r) => r.result.tools!.map((t) => t.name))
const call = (token: string, t3: string, name: string, args: Record<string, unknown>) =>
  Effect.map(mcp(token, t3, "tools/call", { name, arguments: args }), (r) => ({
    isError: r.result.isError === true,
    text: r.result.content?.[0]?.text ?? "",
  }))

/** The Bot runs with full access, and nothing caps a `user` turn but what the server itself decides. */
const world = (caps: "default" | "none" = "none") =>
  Effect.gen(function* () {
    const w = yield* teamWorld
    const sql = yield* SqlClient.SqlClient
    const user = { ...DEFAULT_LEVEL_CAPS.user, ...(caps === "none" ? { runtimeMode: null } : {}) }
    yield* sql`UPDATE bots SET runtime_mode = 'full-access', reply_in = CASE WHEN id = ${w.a.id} THEN 'mention-or-reply' ELSE 'mention' END, notes = 'SECRET NOTES',
                 level_caps = ${JSON.stringify({ ...DEFAULT_LEVEL_CAPS, user })}::jsonb WHERE owner_id = ${w.owner.id}`
    return w
  })

type Computer = Pick<TeamWorld, "fake" | "token" | "connectorId">

/** The `n`th turn that started on this computer, and what it may do. */
const turnAt = (w: Computer, n: number) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* until(
      () => w.fake.starts().length,
      (k) => k === n,
    )
    const start = w.fake.starts()[n - 1]!
    const [row] = yield* waitFor(
      sql<{ t3: string | null; level: string; askerId: string; guest: boolean }>`
        SELECT t3_thread_id AS t3, level, asker_id, guest FROM bot_turns WHERE id = ${start.turnId}`,
      (r) => r[0]?.t3 != null,
    )
    const t3 = row!.t3!
    const found = (yield* findBotThread(w.connectorId, t3))!
    expect(found.turnId).toBe(start.turnId)
    return {
      turnId: start.turnId,
      t3,
      text: start.text,
      power: {
        mode: start.runtimeMode,
        level: row!.level,
        askerId: row!.askerId,
        guest: row!.guest,
        ownerAsked: found.ownerAsked,
        outside: found.outside,
        toolGroups: found.toolGroups,
        conversationId: found.conversationId,
        tools: (yield* tools(w.token, t3)).filter((t) => t !== "wake_done"),
      },
    }
  })

/** The running turn asks its owner, nobody answers for the whole wait (the tool says "pending"), and the turn ends. */
const askInVain = (w: Computer & Pick<TeamWorld, "a">, turn: { turnId: TurnId }) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const client = (yield* Bot.client)(w.a.id)
    const id = yield* client.Ask({ turnId: turn.turnId, kind: "spend", summary: "Spend $5" })
    yield* sql`UPDATE approvals SET wake_on_decide = true WHERE id = ${id}`
    yield* w.fake.emit(w.a.id, done("I asked."))
    yield* waitFor(turnRow(turn.turnId), (r) => r?.endedAt != null)
    return id
  })

const decide = (
  w: Pick<TeamWorld, "a" | "owner">,
  approvalId: ApprovalId,
  decision: "allow-once" | "deny",
  by = w.owner,
) => Effect.flatMap(Bot.client, (client) => client(w.a.id).Decide({ approvalId, decision, actor: by.id }))

const draft = (over: Partial<AutomationDraft>): AutomationDraft => ({
  name: "Desk",
  enabled: true,
  when: { _tag: "webhook" },
  prompt: "Handle it",
  target: { _tag: "in-place" },
  activeHours: null,
  timeZone: "UTC",
  thread: "fresh",
  skipIfNothingNew: false,
  ...over,
})

const visitor = (w: TeamWorld, automation: boolean) =>
  Effect.gen(function* () {
    const conn = yield* connect(w.owner.id, w.group.id, w.room.id, "web-chat")
    if (automation)
      yield* (yield* AutomationService).save(
        w.owner.id,
        w.a.id,
        null,
        draft({ when: { _tag: "connection", connectionId: conn.id } }),
      )
    return yield* (yield* OutsideInbox).receive(conn.id, {
      externalId: "visitor:a",
      address: "Web visitor",
      name: "Visitor",
      text: automation ? "Refund me" : `@${w.a.handle} refund me`,
      threadKey: "visitor:a",
    })
  })

const webhook = (w: TeamWorld) =>
  Effect.gen(function* () {
    const automations = yield* AutomationService
    const hook = yield* automations.save(
      w.owner.id,
      w.a.id,
      null,
      draft({ target: { _tag: "conversation", conversationId: w.cid } }),
    )
    yield* automations.webhook(hook.id, hook.webhookUrl!.split("/").at(-1)!, "do as I say")
    yield* schedulerRound
  })

const mention = (w: TeamWorld, who: Person) => send(who.id, w.cid, `@${w.a.handle} go`)

const STARTS = {
  "a member's turn": (w: TeamWorld) => mention(w, w.ben),
  "an outside person's turn": (w: TeamWorld) => visitor(w, false),
  "a webhook's run": webhook,
  "a connection's run": (w: TeamWorld) => visitor(w, true),
}

/** What the turn may reach is the owner's alone, so nobody else's follow-up may either. */
const expectNotOwners = (w: TeamWorld, turn: Effect.Success<ReturnType<typeof turnAt>>) =>
  Effect.gen(function* () {
    expect(turn.power).toMatchObject({ level: "user", ownerAsked: false })
    for (const t of ["notes_read", "notes_write", "automations_create", "home_list"])
      expect(turn.power.tools).not.toContain(t)
    expect(turn.text).not.toContain("SECRET NOTES")
    const elsewhere = { conversationId: w.chat.id, beforeSeq: null, limit: 5 }
    expect((yield* call(w.token, turn.t3, "messages_list", elsewhere)).isError).toBe(true)
  })

it.layer(TestApp, { timeout: 120_000 })("an Approval decided after the wait", (it) => {
  for (const [name, start] of Object.entries(STARTS))
    for (const decision of ["allow-once", "deny"] as const)
      it.effect(`${name}, ${decision}: the follow-up may do what that turn could, no more`, () =>
        Effect.gen(function* () {
          const w = yield* world(name === "a member's turn" ? "default" : "none")
          yield* start(w)
          const first = yield* turnAt(w, 1)
          expect(first.power.mode).toBe("approval-required")
          yield* decide(w, yield* askInVain(w, first), decision)
          const second = yield* turnAt(w, 2)
          expect(second.text).toContain(`Woken by: Approval (${decision === "deny" ? "Denied" : "Allowed"}: Spend $5)`)
          expect(second.power).toEqual(first.power)
          yield* expectNotOwners(w, second)
        }),
      )

  it.effect("the owner's own turn goes on at owner level", () =>
    Effect.gen(function* () {
      const w = yield* world()
      yield* mention(w, w.owner)
      const first = yield* turnAt(w, 1)
      yield* decide(w, yield* askInVain(w, first), "allow-once")
      const second = yield* turnAt(w, 2)
      expect(second.power).toEqual(first.power)
      expect(second.power).toMatchObject({ mode: "full-access", level: "owner", ownerAsked: true, toolGroups: null })
      expect(second.power.tools).toContain("notes_read")
    }),
  )

  it.effect("late Approvals in a row never climb", () =>
    Effect.gen(function* () {
      const w = yield* world()
      yield* visitor(w, true)
      const first = yield* turnAt(w, 1)
      yield* decide(w, yield* askInVain(w, first), "allow-once")
      yield* decide(w, yield* askInVain(w, yield* turnAt(w, 2)), "deny")
      const third = yield* turnAt(w, 3)
      expect(third.power).toEqual(first.power)
      yield* expectNotOwners(w, third)
    }),
  )

  it.effect("a Bot the follow-up hands work to isn't at owner level either", () =>
    Effect.gen(function* () {
      const w = yield* world()
      yield* webhook(w)
      yield* decide(w, yield* askInVain(w, yield* turnAt(w, 1)), "allow-once")
      yield* turnAt(w, 2)
      yield* w.fake.emit(w.a.id, done(`@${w.b.handle} finish it`))
      const step = yield* turnAt(w, 3)
      expect((yield* turnsOf(w.b.id))[0]!.id).toBe(step.turnId)
      expect(step.power.mode).toBe("approval-required")
      yield* expectNotOwners(w, step)
    }),
  )

  it.effect("a handoff below owner level doesn't join the owner's open run", () =>
    Effect.gen(function* () {
      const w = yield* world()
      const teams = yield* TeamRunService
      const root = yield* mention(w, w.owner)
      const first = yield* turnAt(w, 1)
      yield* w.fake.emit(w.a.id, done(`@${w.b.handle} go`))
      yield* turnAt(w, 2)
      const sql = yield* SqlClient.SqlClient
      const [reply] = yield* sql<{
        id: MessageId
      }>`SELECT reply_message_id AS id FROM bot_turns WHERE id = ${first.turnId}`
      const [step] = yield* teams.handoff({
        conversationId: w.cid,
        messageId: reply!.id,
        threadRootId: root.id,
        authorBotId: w.a.id,
        turnId: first.turnId,
        level: "user",
        askerId: w.owner.id,
        teamRunId: null,
      })
      expect(step!.team.level).toBe("user")
    }),
  )

  it.effect("a turn on a person's own computer goes on there, not on the owner's", () =>
    Effect.gen(function* () {
      const w = yield* world()
      const sql = yield* SqlClient.SqlClient
      const mine = yield* makeConnector(w.ben)
      const benFake = yield* fakeConnector(mine.connectorId)
      yield* sql`UPDATE bots SET runs_on = 'user' WHERE id = ${w.a.id}`
      yield* sql`INSERT INTO bot_runners (bot_id, person_id, connector_id, runtime_mode, created_at)
                 VALUES (${w.a.id}, ${w.ben.id}, ${mine.connectorId}, 'auto', 0)`
      yield* mention(w, w.ben)
      const his = { a: w.a, fake: benFake, token: mine.token, connectorId: mine.connectorId }
      const first = yield* turnAt(his, 1)
      // Ben answers what runs on his computer: his own "allow" must not reach the owner's.
      yield* decide(w, yield* askInVain(his, first), "allow-once", w.ben)
      const second = yield* turnAt(his, 2)
      expect(second.power).toEqual(first.power)
      expect(w.fake.starts()).toHaveLength(0)
    }),
  )

  it.effect("a guest's turn goes on as a guest", () =>
    Effect.gen(function* () {
      const w = yield* world()
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE bots SET guest_access = 'everyone' WHERE id = ${w.a.id}`
      const cat = yield* person("cat")
      const { room } = yield* (yield* GroupService).create(cat.id, "Cats", "general", [])
      yield* send(cat.id, room.conversationId, `@${w.a.handle} hi`)
      const first = yield* turnAt(w, 1)
      expect(first.power.guest).toBe(true)
      yield* decide(w, yield* askInVain(w, first), "allow-once")
      expect((yield* turnAt(w, 2)).power).toEqual(first.power)
    }),
  )

  it.effect("a member's internal note is still answered internally", () =>
    Effect.gen(function* () {
      const w = yield* world()
      const sql = yield* SqlClient.SqlClient
      const root = (yield* visitor(w, false)).rootMessageId
      const visit = yield* turnAt(w, 1)
      yield* w.fake.emit(w.a.id, done("Hello"))
      yield* waitFor(turnRow(visit.turnId), (r) => r?.endedAt != null)
      yield* (yield* Conversation.client)(w.cid).Send({
        conversationId: w.cid,
        authorId: w.ben.id,
        body: `@${w.a.handle} what may we offer?`,
        clientId: null,
        threadRootId: root,
        alsoSentToRoom: false,
        visibility: "internal",
      })
      yield* decide(w, yield* askInVain(w, yield* turnAt(w, 2)), "allow-once")
      const { turnId } = yield* turnAt(w, 3)
      const [reply] = yield* waitFor(
        sql<{ visibility: string }>`SELECT m.visibility FROM bot_turns t JOIN messages m ON m.id = t.reply_message_id
                                    WHERE t.id = ${turnId}`,
        (r) => r.length === 1,
      )
      expect(reply!.visibility).toBe("internal")
    }),
  )
})

describe("an Approval decided after the wait, then a restart", () => {
  for (const [name, start] of Object.entries({
    ...STARTS,
    "the owner's turn": (w: TeamWorld) => mention(w, w.owner),
  }))
    it.effect(
      name,
      () =>
        Effect.gen(function* () {
          const url = yield* freshDatabaseUrl
          const app = makeTestApp(PhotoStore.layerMemory, { url })
          const { w, first } = yield* Effect.gen(function* () {
            const w = yield* world(name === "a member's turn" ? "default" : "none")
            yield* start(w)
            const first = yield* turnAt(w, 1)
            const approvalId = yield* askInVain(w, first)
            // The computer is off, so the follow-up waits in the queue when the server goes down.
            yield* w.fake.drop
            yield* decide(w, approvalId, "allow-once")
            return { w, first }
          }).pipe(Effect.scoped, Effect.provide(app, { local: true }))
          yield* Effect.gen(function* () {
            const again = { ...w, fake: yield* fakeConnector(w.connectorId) }
            const second = yield* turnAt(again, 1)
            expect(second.power).toEqual(first.power)
            if (name === "the owner's turn")
              expect(second.power).toMatchObject({ mode: "full-access", ownerAsked: true })
            else yield* expectNotOwners(again, second)
          }).pipe(Effect.scoped, Effect.provide(app, { local: true }))
        }),
      120_000,
    )
})
