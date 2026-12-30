import { it } from "@effect/vitest"
import {
  AgentRpcs,
  ChatRpcs,
  ConsentRpcs,
  type DecisionId,
  known,
  NawahRpcs,
  type Person,
  PushRpcs,
  ReportRpcs,
  SummaryRpcs,
} from "@nawah/contracts"
import { READING } from "@nawah/contracts/suspendedCalls"
import { Effect, Fiber, Stream } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { connect } from "../../scripts/client.ts"
import { botWorld, turnStates, waitFor } from "../../test/bots.ts"
import { baseUrl, Server } from "../../test/httpServer.ts"
import { world } from "../../test/reports.ts"
import { groupWith, send, signedUp } from "../../test/support.ts"
import { schedulerRound } from "../automations/AutomationScheduler.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { findBotThread } from "../mcp/mcp.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { Decisions } from "./Decisions.ts"

const SUSPENDED = { _tag: "Forbidden", ...known("suspended") }
const EVERY = new Set(
  [NawahRpcs, AgentRpcs, SummaryRpcs, PushRpcs, ChatRpcs, ConsentRpcs, ReportRpcs].flatMap((g) => [
    ...g.requests.keys(),
  ]),
)

it("the list of calls for a suspended person names real calls, and none that writes to others", () => {
  expect([...READING].filter((tag) => !EVERY.has(tag))).toEqual([])
  const refused = [...EVERY].filter((tag) => !READING.has(tag))
  for (const tag of [
    "messages.send",
    "messages.edit",
    "messages.forward",
    "messages.react",
    "messages.pin",
    "polls.vote",
    "polls.close",
    "todos.mark",
    "stories.post",
    "stories.react",
    "stories.reply",
    "chats.open",
    "people.openInvite",
    "people.inviteCode",
    "groups.create",
    "groups.update",
    "groups.join",
    "groups.createInvite",
    "groups.addPeople",
    "channels.create",
    "channels.join",
    "channels.update",
    "stickers.add",
    "me.update",
    "me.setPhoto",
    "me.setStatus",
    "conversations.typing",
    "bots.create",
    "agents.updateBot",
    "automations.runNow",
    "automations.save",
    "connections.save",
    "teamRuns.continue",
    "templates.publish",
    "threads.rename",
    "privateMessages.ask",
    "reports.decide",
    "reports.sanction",
    "reports.setTrusted",
  ])
    expect(refused).toContain(tag)
})

const suspend = (owner: Person, who: Person) =>
  Effect.flatMap(Decisions, (d) => d.sanction(owner.id, who.id, "suspend", 1, "Enough"))
const upload = (url: string, token: string) =>
  Effect.promise(async () => {
    const res = await fetch(`${url}/api/media`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "text/plain", "x-nawah-media": '{"name":"a.txt"}' },
      body: "hello",
    })
    return res.status
  })

it.layer(Server, { timeout: 120_000 })("suspended", (it) => {
  it.effect(
    "on the socket and by upload: reads, hears of it live, appeals; writes nothing, until it ends by itself",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const [owner] = yield* world()
          const url = yield* baseUrl
          const sql = yield* Effect.service(SqlClient.SqlClient)
          const ann = yield* signedUp("ann")
          const { room } = yield* (yield* GroupService).create(ann.person.id, "Team", "general", [])
          const client = yield* connect(url, ann.token)
          const say = (n: number) =>
            client["messages.send"]({
              conversationId: room.conversationId,
              body: `hello ${n}`,
              clientId: `client-${n}`,
              threadRootId: null,
              alsoSentToRoom: false,
              replyToId: null,
            })
          yield* say(1)
          const told = yield* client["reports.changes"]().pipe(Stream.take(1), Stream.runDrain, Effect.forkScoped)
          yield* client["reports.status"]({})
          yield* suspend(owner, ann.person)
          yield* Fiber.join(told)
          const { standing } = yield* client["reports.status"]({})
          expect(standing).toMatchObject({ kind: "suspended", until: expect.any(Number) })
          expect(yield* Effect.flip(say(2))).toMatchObject(SUSPENDED)
          expect(yield* Effect.flip(client["people.inviteCode"]({}))).toMatchObject(SUSPENDED)
          expect(yield* upload(url, ann.token)).toBe(403)
          const said = yield* client["messages.list"]({
            conversationId: room.conversationId,
            beforeSeq: null,
            limit: 5,
          })
          expect(said.map((m) => m.body)).toContain("hello 1")
          const [mine] = yield* client["reports.mine"]({})
          expect(mine).toMatchObject({ action: "suspend", reason: "Enough" })
          expect(
            (yield* client["reports.appeal"]({ decisionId: mine!.id as DecisionId, text: "Sorry" })).appeal,
          ).toMatchObject({ accepted: null })
          yield* sql`UPDATE sanctions SET until = 0`
          yield* say(3)
          expect(yield* upload(url, ann.token)).toBe(201)
        }),
      ),
  )

  it.effect(
    "their Bot answers nobody, has no tools, stops at once, and its automations wait; an ended one goes on",
    () =>
      Effect.gen(function* () {
        const [owner] = yield* world()
        const sql = yield* Effect.service(SqlClient.SqlClient)
        const w = yield* botWorld()
        const { people, group, rooms } = yield* groupWith(["gia", "ben"])
        const ben = people[1]!
        const groups = yield* GroupService
        const invite = yield* groups.createInvite(people[0]!.id, group.id, 3_600_000, null)
        yield* groups.join(w.owner.id, invite.code)
        yield* sql`UPDATE groups SET owner_id = ${w.owner.id} WHERE id = ${group.id}`
        yield* groups.addBot(w.owner.id, group.id, w.bot.id)
        yield* sql`UPDATE bots SET use_access = 'members' WHERE id = ${w.bot.id}`
        const automations = yield* AutomationService
        const daily = yield* automations.save(w.owner.id, w.bot.id, null, {
          name: "Look",
          enabled: true,
          when: { _tag: "interval", minutes: 60 },
          prompt: "look",
          target: { _tag: "bot-chat" },
          activeHours: null,
          timeZone: "UTC",
          thread: "fresh",
          skipIfNothingNew: false,
        })

        yield* send(ben.id, rooms[0]!.conversationId, `@${w.bot.handle} hello`)
        yield* waitFor(
          sql`SELECT 1 FROM bot_turns WHERE bot_id = ${w.bot.id} AND t3_thread_id IS NOT NULL`,
          (r) => r.length === 1,
        )
        const [turn] = yield* sql<{ t3: string }>`SELECT t3_thread_id AS t3 FROM bot_turns WHERE bot_id = ${w.bot.id}`
        expect((yield* findBotThread(w.connectorId, turn!.t3))?.botId).toBe(w.bot.id)

        yield* suspend(owner, w.owner)
        expect(yield* findBotThread(w.connectorId, turn!.t3)).toBeNull()
        yield* waitFor(
          Effect.sync(() => w.fake.commands),
          (c) => c.some((x) => x._tag === "Stop"),
        )
        const before = (yield* turnStates(w.bot.id)).length
        yield* send(ben.id, rooms[0]!.conversationId, `@${w.bot.handle} are you there?`)
        yield* sql`UPDATE automations SET next_at = -1 WHERE id = ${daily.id}`
        yield* schedulerRound
        expect(yield* sql`SELECT 1 FROM automation_runs WHERE automation_id = ${daily.id}`).toEqual([])
        expect((yield* turnStates(w.bot.id)).length).toBe(before)
        yield* sql`UPDATE sanctions SET until = 0`
        expect(yield* (yield* Workspace).acts(w.owner.id)).toBe(true)
      }),
  )
})
