import {
  type GroupId,
  type Person,
  type PersonId,
  type ServerRules,
  type SessionId,
  WORKSPACE_RULES,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { CurrentPerson } from "../src/auth/CurrentPerson.ts"
import { BotService } from "../src/bots/BotService.ts"
import { OPEN_SETTINGS } from "../src/config/ownerSettings.ts"
import { syncBot } from "../src/connectors/online.ts"
import { GroupService } from "../src/groups/GroupService.ts"
import { PhotoStore } from "../src/groups/PhotoStore.ts"
import { agentHandlers } from "../src/rpc/agentHandlers.ts"
import { handlers } from "../src/rpc/handlers.ts"
import { Workspace } from "../src/workspace/Workspace.ts"
import { fakeConnector, makeConnector } from "./bots.ts"
import { makeTestApp, person } from "./support.ts"

/** A workspace where everyone may make other Groups (specs/workspace-groups/SPEC.md), unless `rules` say otherwise. */
export const companyApp = (rules: Partial<ServerRules> = {}) =>
  makeTestApp(PhotoStore.layerMemory, {
    owner: { ...OPEN_SETTINGS, rules: { ...WORKSPACE_RULES, createGroups: "everyone", ...rules } },
  })

/** The main Group with its owner, once per app. */
export const mainGroup = Effect.gen(function* () {
  const w = yield* Workspace
  const sql = yield* SqlClient.SqlClient
  if ((yield* w.homeGroupId) === null) {
    const boss = yield* person("Boss")
    const id = yield* sql.withTransaction((yield* GroupService).createHome(boss.id, "Acme"))
    yield* w.claim(boss.id, id)
  }
  return { boss: (yield* w.ownerId)!, home: (yield* w.homeGroupId)! }
})

/** People of the company: in the main Group. */
export const hired = (...names: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const { home } = yield* mainGroup
    const sql = yield* SqlClient.SqlClient
    const groups = yield* GroupService
    return yield* Effect.forEach(names, (name) =>
      Effect.gen(function* () {
        const who = yield* person(name)
        yield* sql.withTransaction(groups.admit(who.id, { groupId: home }))
        return who
      }),
    )
  })

/** Another Group, with people who joined it one after the other. */
export const otherGroup = (name: string, owner: Person, ...members: ReadonlyArray<Person>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const { group, room } = yield* (yield* GroupService).create(owner.id, name, "general", [])
    for (const [i, m] of members.entries()) {
      yield* sql.withTransaction((yield* GroupService).admit(m.id, { groupId: group.id }))
      yield* sql`UPDATE group_members SET joined_at = ${1000 + i} WHERE group_id = ${group.id} AND member_id = ${m.id}`
    }
    return { id: group.id, group, room, conversationId: room.conversationId }
  })

/** Every handler this needs, as one person's socket has them. */
export const socketOf = (personId: PersonId) =>
  Effect.all({ api: handlers, agent: agentHandlers }).pipe(
    Effect.map(({ api, agent }) => ({ ...api, ...agent })),
    Effect.provideService(CurrentPerson, { personId, sessionId: "test" as SessionId }),
  )

let bots = 0
/** A Bot of `owner`, on a computer that is on. */
export const botOf = (owner: Person, home: GroupId | null = null) =>
  Effect.gen(function* () {
    const { connectorId } = yield* makeConnector(owner)
    const fake = yield* fakeConnector(connectorId)
    const bot = yield* (yield* BotService).create(owner.id, {
      connectorId,
      t3ProjectId: "proj-1" as never,
      handle: `helper${++bots}${Math.random().toString(36).slice(2, 7)}`,
      displayName: "Helper",
      replyIn: "mention",
      runtimeMode: "auto",
      model: null,
      ...(home === null ? {} : { kind: "group" as const, homeGroupId: home }),
    })
    yield* syncBot(connectorId)
    return { bot, fake }
  })

/** Who is in the Group, people and Bots. */
export const inside = (groupId: GroupId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql<{ id: string }>`SELECT member_id AS id FROM group_members WHERE group_id = ${groupId}`
    return new Set(rows.map((r) => r.id))
  })

export const tag = <A, E extends { readonly _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  self.pipe(
    Effect.as("ok"),
    Effect.catch((e) => Effect.succeed(e._tag as string)),
  )
