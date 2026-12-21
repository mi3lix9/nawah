import type { BotId, Message, Person, PersonId, SessionId, TurnEvent, TurnId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { CurrentPerson } from "../src/auth/CurrentPerson.ts"
import { Bot } from "../src/bots/Bot.ts"
import { BotService } from "../src/bots/BotService.ts"
import { syncBot } from "../src/connectors/online.ts"
import { GroupService } from "../src/groups/GroupService.ts"
import { teamHandlers } from "../src/rpc/teamHandlers.ts"
import { botWorld, fakeConnector, makeConnector, thread, until, waitFor } from "./bots.ts"
import { flush, makeAdmin, person, send } from "./support.ts"

let n = 0
const handle = (name: string) => `${name}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`

export const done =
  (text: string) =>
  (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text })

/**
 * Ann owns Bots `a` and `b` on one computer, both in a Group room with Ben. Everyone in the room may use them
 * (`useAccess` members), so Ben asks at level `user` and Ann at `owner`.
 */
export const teamWorld = Effect.gen(function* () {
  const w = yield* botWorld()
  const bots = yield* BotService
  const groups = yield* GroupService
  const sql = yield* SqlClient.SqlClient
  const b = yield* bots.create(w.owner.id, {
    connectorId: w.connectorId,
    t3ProjectId: "proj-1" as never,
    handle: handle("builder"),
    displayName: "Builder",
    replyIn: "mention",
    runtimeMode: "auto",
    model: null,
  })
  yield* syncBot(w.connectorId)
  const ben = yield* person("ben")
  const { group, room } = yield* groups.create(w.owner.id, "Team", "general", [])
  const invite = yield* groups.createInvite(w.owner.id, group.id, 3_600_000, null)
  yield* groups.join(ben.id, invite.code)
  yield* groups.addBot(w.owner.id, group.id, w.bot.id)
  yield* groups.addBot(w.owner.id, group.id, b.id)
  yield* sql`UPDATE bots SET use_access = 'members' WHERE owner_id = ${w.owner.id}`
  return { ...w, a: w.bot, b, ben, group, room, cid: room.conversationId }
})
export type TeamWorld = Effect.Success<typeof teamWorld>

/** Another Bot of Ann's on the same computer, in the room or not. */
export const annBot = (w: TeamWorld, inRoom: boolean) =>
  Effect.gen(function* () {
    const bots = yield* BotService
    const bot = yield* bots.create(w.owner.id, {
      connectorId: w.connectorId,
      t3ProjectId: "proj-1" as never,
      handle: handle("extra"),
      displayName: "Extra",
      replyIn: "mention",
      runtimeMode: "auto",
      model: null,
    })
    yield* syncBot(w.connectorId)
    const sql = yield* SqlClient.SqlClient
    yield* sql`UPDATE bots SET use_access = 'members' WHERE id = ${bot.id}`
    if (inRoom) yield* (yield* GroupService).addBot(w.owner.id, w.group.id, bot.id)
    return bot
  })

/** A Bot of Ben's on his own computer, added to the room. */
export const benBot = (w: TeamWorld) =>
  Effect.gen(function* () {
    const bots = yield* BotService
    const { connectorId } = yield* makeConnector(w.ben)
    const fake = yield* fakeConnector(connectorId)
    const bot = yield* bots.create(w.ben.id, {
      connectorId,
      t3ProjectId: "proj-1" as never,
      handle: handle("benbot"),
      displayName: "Ben's Bot",
      replyIn: "mention",
      runtimeMode: "auto",
      model: null,
    })
    yield* syncBot(connectorId)
    yield* makeAdmin(w.group.id, w.ben.id)
    yield* (yield* GroupService).addBot(w.ben.id, w.group.id, bot.id)
    const sql = yield* SqlClient.SqlClient
    yield* sql`UPDATE bots SET use_access = 'members' WHERE id = ${bot.id}`
    return { bot, fake }
  })

/** `asker` asks `a` in the room; answers once `a`'s turn started. The message is the Thread's root. */
export const kickoff = (w: TeamWorld, asker: Person, text = "plan the release") =>
  Effect.gen(function* () {
    const before = w.fake.starts().length
    const root = yield* send(asker.id, w.cid, `@${w.a.handle} ${text}`)
    yield* until(
      () => w.fake.starts().length,
      (k) => k === before + 1,
    )
    return root
  })

/** Answers the latest started turn of `botId` with `text`, and waits until that turn ended (its handoff decided). */
export const finish = (w: TeamWorld, botId: BotId, text: string) =>
  Effect.gen(function* () {
    const turnId = w.fake.starts().at(-1)!.turnId
    yield* w.fake.emit(botId, done(text))
    yield* waitFor(turnRow(turnId), (r) => r?.endedAt != null)
    // The wake is forked: a round trip through every Bot's entity lets it land.
    yield* flush
  })

export const turnRow = (turnId: string) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{
      botId: string
      state: string
      level: string
      askerId: string
      teamRunId: string | null
      endedAt: number | null
    }>`SELECT bot_id, state, level, asker_id, team_run_id, ended_at FROM bot_turns WHERE id = ${turnId}`.pipe(
      Effect.map((r) => r[0]),
    ),
  )

export const turnsOf = (botId: BotId) =>
  Effect.flatMap(
    Effect.service(SqlClient.SqlClient),
    (sql) =>
      sql<{ id: string; state: string; level: string; askerId: string; teamRunId: string | null }>`
      SELECT id, state, level, asker_id, team_run_id FROM bot_turns WHERE bot_id = ${botId} ORDER BY id`,
  )

export const runsIn = (rootId: string) =>
  Effect.flatMap(
    Effect.service(SqlClient.SqlClient),
    (sql) =>
      sql<{ id: string; state: string; starterId: string; maxSteps: number }>`
      SELECT id, state, starter_id, max_steps FROM team_runs WHERE root_message_id = ${rootId} ORDER BY started_at`,
  )

/** An ordering point: every message sent to the Bot's entity before is handled. */
export const settleBot = (botId: BotId) =>
  Effect.flatMap(Bot.client, (client) =>
    client(botId).TurnEvent({ event: { _tag: "Text", turnId: "t_none" as TurnId, text: "" } }),
  ).pipe(Effect.orDie, Effect.andThen(flush))

/** The team run RPC handlers as one person calls them. */
export const teamAs = (personId: PersonId) =>
  teamHandlers.pipe(Effect.provideService(CurrentPerson, { personId, sessionId: "test" as SessionId }))

/** The replies of a Thread as `viewer` reads them. */
export const replies = (viewer: Person, rootId: Message["id"]) => Effect.map(thread(viewer, rootId), (t) => t.replies)
