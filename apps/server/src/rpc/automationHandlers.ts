import type {
  AskAccess,
  AutomationDraft,
  AutomationId,
  BotId,
  BotKind,
  ConnectorId,
  Gates,
  GroupId,
  Initiative,
  T3ProjectId,
  TeamLimits,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { makeDispatch } from "../automations/AutomationScheduler.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { Bot } from "../bots/Bot.ts"
import { BotKinds } from "../bots/BotKinds.ts"
import { BotPlaces, type PlacePatch } from "../bots/BotPlaces.ts"
import { BotService } from "../bots/BotService.ts"
import { makeSettleBots } from "../bots/settle.ts"
import { dieCluster } from "../cluster.ts"
import { rosterFor } from "../teams/roster.ts"
import { TeamRunService } from "../teams/TeamRunService.ts"

/** Team runs shown in a Bot's activity. */
const TEAM_RUNS_SHOWN = 10

/** Automations, Bot notes, activity, roster and the Bot's agent settings (specs/bot-platform/SPEC.md §3, §5). */
export const automationHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const automations = yield* AutomationService
  const bots = yield* BotService
  const places = yield* BotPlaces
  const kinds = yield* BotKinds
  const settle = yield* makeSettleBots
  const botClient = yield* Bot.client
  const teams = yield* TeamRunService
  const sql = yield* SqlClient.SqlClient
  // "Run now" is handed to the Bot at once instead of on the scheduler's next round.
  const dispatch = yield* makeDispatch

  return {
    "agents.updateBot": (p: {
      botId: BotId
      initiative?: Initiative
      role?: string
      askAccess?: AskAccess
      gates?: Gates
      gatesFollowMode?: boolean
      teamLimits?: TeamLimits
    }) => automations.updateBot(me, p.botId, p),
    "bots.move": (p: { botId: BotId; connectorId: ConnectorId; t3ProjectId: T3ProjectId | null }) =>
      Effect.gen(function* () {
        const move = yield* bots.planMove(me, p.botId, p.connectorId, p.t3ProjectId)
        const removedRules = move === null ? 0 : yield* botClient(p.botId).Move(move).pipe(dieCluster)
        return { bot: yield* bots.announce(p.botId), removedRules }
      }),
    "bots.places": (p: { botId: BotId }) => places.list(me, p.botId),
    "bots.setPlace": (p: { botId: BotId; groupId: GroupId; patch: PlacePatch }) =>
      places.set(me, p.botId, p.groupId, p.patch),
    "bots.inGroup": (p: { groupId: GroupId }) => places.inGroup(me, p.groupId),
    "bots.kindChanges": (p: { botId: BotId; kind: BotKind; homeGroupId?: GroupId | null }) =>
      kinds.changes(me, p.botId, p.kind, p.homeGroupId ?? null),
    "bots.setKind": (p: { botId: BotId; kind: BotKind; homeGroupId?: GroupId | null }) =>
      Effect.gen(function* () {
        yield* kinds.set(me, p.botId, p.kind, p.homeGroupId ?? null)
        return (yield* settle([p.botId]))[0]!
      }),
    "agents.notes": (p: { botId: BotId; groupId?: GroupId }) => automations.notes(me, p.botId, p.groupId ?? null),
    "agents.setNotes": (p: { botId: BotId; groupId?: GroupId; notes: string }) =>
      automations.setNotes(me, p.botId, p.groupId ?? null, p.notes),
    "automations.list": (p: { botId: BotId }) => automations.list(me, p.botId),
    "automations.save": (p: { botId: BotId; id: AutomationId | null; draft: AutomationDraft }) =>
      automations.save(me, p.botId, p.id, p.draft),
    "automations.delete": (p: { id: AutomationId }) => automations.remove(me, p.id),
    "automations.runNow": (p: { id: AutomationId; sample?: string }) =>
      automations
        .runNow(me, p.id, p.sample ?? null)
        .pipe(Effect.tap(() => dispatch.pipe(Effect.ignoreCause, Effect.forkDetach))),
    "automations.runs": (p: { id: AutomationId; before?: number | null }) =>
      automations.runs(me, p.id, p.before ?? null),
    "automations.rotateWebhook": (p: { id: AutomationId }) => automations.rotateWebhook(me, p.id),
    "automations.inGroup": (p: { groupId: GroupId }) => automations.inGroup(me, p.groupId),
    // The owner check is in `activity`; team runs come from the teams slice: runs with a step by this Bot.
    "agents.activity": (p: { botId: BotId }) =>
      Effect.gen(function* () {
        const activity = yield* automations.activity(me, p.botId)
        return { ...activity, teamRuns: [...(yield* teams.ofBot(p.botId, TEAM_RUNS_SHOWN))] }
      }),
    // Every conversation they share, not one (SPEC bot-platform §4).
    "agents.roster": (p: { botId: BotId }) =>
      bots
        .requireOwner(me, p.botId)
        .pipe(Effect.andThen(rosterFor(p.botId).pipe(Effect.provideService(SqlClient.SqlClient, sql)))),
  }
})
