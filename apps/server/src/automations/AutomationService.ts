import {
  AUTOMATION_FAILURE_LIMIT,
  Forbidden,
  Invalid,
  MAX_AUTOMATIONS_PER_BOT,
  MAX_BOT_MADE_AUTOMATIONS,
  MAX_NOTES_LENGTH,
  MAX_SCRATCH_LENGTH,
  NotFound,
  type AgentActivity,
  type AskAccess,
  type Automation,
  type AutomationDraft,
  type AutomationId,
  type AutomationOutcome,
  type AutomationRun,
  type AutomationRunId,
  type AutomationTarget,
  type Bot,
  type BotId,
  type ConversationId,
  type Gates,
  type GroupId,
  type Initiative,
  type MessageId,
  type PersonId,
  type RoomId,
  type TeamLimits,
  type TurnId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { BotService } from "../bots/BotService.ts"
import { tellOwner } from "../bots/cards.ts"
import { defaultRoom, lockBots } from "../bots/kinds.ts"
import { ServerConfig } from "../config/ServerConfig.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { GroupPermissions, inGroup } from "../permissions/GroupPermissions.ts"
import { asPerson, newId, now, randomToken } from "../util.ts"
import { type Origin, scratchOf } from "../bots/threads.ts"
import { Workspace } from "../workspace/Workspace.ts"
import {
  AUTOMATION_COLUMNS,
  AUTOMATION_FROM,
  RUN_COLUMNS,
  toAutomation,
  toRun,
  type AutomationRow,
  type RunRow,
} from "./rows.ts"
import { updateTeamSettings } from "../teams/TeamSettings.ts"
import { LATE_AFTER_MS, nextAt, nextOpen } from "./schedule.ts"

/** A run waiting to be handed to the Bot (the scheduler, a webhook, a Group event, "Run now"). */
export interface NewRun {
  readonly reason: string
  readonly payload?: string | null
  readonly dueAt?: number
  readonly late?: boolean
  /** Where the event happened, for an `in-place` target. */
  readonly placeConversationId?: string | null
  readonly placeThreadRootId?: string | null
}

/** How a run ended, from the Bot entity. */
export interface RunEnd {
  readonly outcome: Exclude<AutomationOutcome, "queued" | "running" | "missed">
  readonly summary?: string | null
  readonly messageId?: MessageId | null
  readonly conversationId?: ConversationId | null
}

export type WebhookResult = "accepted" | "not-found" | "rate-limited" | "off"

/** One run per this long per automation through its webhook. */
export const WEBHOOK_EVERY_MS = 10_000
export const MAX_WEBHOOK_BODY = 64 * 1024
/** Shown activity: at most this many upcoming and recent runs. */
const ACTIVITY_LIMIT = 20
const RUNS_PAGE = 50

/** Is `zone` an IANA zone name Intl knows? */
export const knownZone = (zone: string): boolean => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** Constant-time string compare, for webhook secrets. */
const sameSecret = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export class AutomationService extends Context.Service<
  AutomationService,
  {
    // ---- the owner (RPC) ----------------------------------------------------------------------------------------
    list(me: PersonId, botId: BotId): Effect.Effect<Array<Automation>, NotFound | Forbidden>
    save(
      me: PersonId,
      botId: BotId,
      id: AutomationId | null,
      draft: AutomationDraft,
    ): Effect.Effect<Automation, NotFound | Forbidden | Invalid>
    /** `save` inside the caller's transaction, which tells the owner with `announce` once it is through. */
    saveQuietly(
      me: PersonId,
      botId: BotId,
      id: AutomationId | null,
      draft: AutomationDraft,
    ): Effect.Effect<unknown, NotFound | Forbidden | Invalid>
    remove(me: PersonId, id: AutomationId): Effect.Effect<void, NotFound | Forbidden>
    runs(
      me: PersonId,
      id: AutomationId,
      before: number | null,
    ): Effect.Effect<Array<AutomationRun>, NotFound | Forbidden>
    rotateWebhook(me: PersonId, id: AutomationId): Effect.Effect<Automation, NotFound | Forbidden | Invalid>
    /** Every automation in a Group's rooms (its events, or posting in one of its rooms). ManageGroup. */
    inGroup(me: PersonId, groupId: GroupId): Effect.Effect<Array<Automation>, NotFound | Forbidden>
    activity(me: PersonId, botId: BotId): Effect.Effect<AgentActivity, NotFound | Forbidden>
    /** The Bot Chat's notes (`groupId` null), or those of a Group the Bot is in. */
    notes(me: PersonId, botId: BotId, groupId: GroupId | null): Effect.Effect<string, NotFound | Forbidden | Invalid>
    setNotes(
      me: PersonId,
      botId: BotId,
      groupId: GroupId | null,
      notes: string,
    ): Effect.Effect<void, NotFound | Forbidden | Invalid>
    /** Initiative, gates, role, askAccess and teamLimits; left-out keys stay. Returns the Bot as it is now. */
    updateBot(
      me: PersonId,
      botId: BotId,
      change: {
        readonly initiative?: Initiative
        readonly gates?: Gates
        readonly gatesFollowMode?: boolean
        readonly role?: string
        readonly askAccess?: AskAccess
        readonly teamLimits?: TeamLimits
      },
    ): Effect.Effect<Bot, NotFound | Forbidden>
    /** Queues a run now ("Run now"). Owner only. */
    runNow(me: PersonId, id: AutomationId, sample: string | null): Effect.Effect<AutomationRun, NotFound | Forbidden>

    // ---- the Bot itself (MCP) -------------------------------------------------------------------------------------
    listForBot(botId: BotId): Effect.Effect<Array<Automation>>
    /** A Bot's own automation: initiative `full`, at most MAX_BOT_MADE_AUTOMATIONS. */
    createByBot(botId: BotId, draft: AutomationDraft): Effect.Effect<Automation, Invalid | Forbidden>
    /** Only one it made. */
    cancelByBot(botId: BotId, id: AutomationId): Effect.Effect<void, NotFound | Forbidden>
    /** Where an automation posts unless told otherwise: the Bot Chat, or a "group" Bot's default room. */
    defaultTarget(botId: BotId): Effect.Effect<AutomationTarget, Invalid>
    botNotes(botId: BotId, groupId: GroupId | null): Effect.Effect<string>
    setBotNotes(botId: BotId, groupId: GroupId | null, notes: string): Effect.Effect<void, Invalid>
    /** `wake_done`: what the Bot said about this run, and its new scratch. */
    wakeDone(
      botId: BotId,
      runId: AutomationRunId,
      done: { readonly notify: boolean; readonly summary?: string | undefined; readonly scratch?: string | undefined },
    ): Effect.Effect<void, NotFound | Invalid>

    // ---- runs -----------------------------------------------------------------------------------------------------
    /** Inserts a queued run for the scheduler to hand on; null when the automation is gone or off. */
    queueRun(id: AutomationId, run: NewRun): Effect.Effect<AutomationRun | null>
    /** The entity queued the run's turn (it may still wait for the computer). */
    startRun(runId: AutomationRunId, turnId: TurnId): Effect.Effect<void>
    /** The turn began: `running`, and `late` when it began long after it was due. */
    beginRun(runId: AutomationRunId): Effect.Effect<void>
    /** Records how a run ended and moves the automation on: failures, back-off, turning off. */
    finishRun(runId: AutomationRunId, end: RunEnd): Effect.Effect<void>
    /** Is this a webhook automation's id with its secret? Checked before its body is read. */
    knowsWebhook(id: string, secret: string): Effect.Effect<boolean>
    /** A POST to the webhook URL. */
    webhook(id: string, secret: string, body: string): Effect.Effect<{ result: WebhookResult; runId: string | null }>
    /** One automation as its owner sees it, null when gone. */
    load(id: AutomationId): Effect.Effect<Automation | null>
    /** Sends the owner every automation of the Bot again (some were paused from outside this service). */
    announce(botId: BotId): Effect.Effect<void>
  }
>()("@nawah/server/automations/AutomationService") {
  static readonly layer = Layer.effect(
    AutomationService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const bots = yield* BotService
      const events = yield* LiveEvents
      const permissions = yield* GroupPermissions
      const conversations = yield* ConversationService
      const messages = yield* MessageService
      const inbox = yield* InboxService
      const { publicUrl } = yield* ServerConfig.pipe(Effect.orDie)

      const rowOf = (id: string) =>
        sql<AutomationRow>`SELECT ${sql.unsafe(AUTOMATION_COLUMNS)} FROM ${sql.unsafe(AUTOMATION_FROM)} WHERE au.id = ${id}`.pipe(
          Effect.map((rows) => rows[0] ?? null),
          Effect.orDie,
        )

      const forOwner = (r: AutomationRow) => toAutomation(r, publicUrl)

      const publishUpserted = (r: AutomationRow) =>
        events.publish([asPerson(r.ownerId)], { _tag: "AutomationUpserted", automation: forOwner(r) })

      const publishRun = Effect.fnUntraced(function* (runId: string) {
        const [run] = yield* sql<RunRow & { ownerId: string }>`
          SELECT ${sql.unsafe(
            RUN_COLUMNS.split(", ")
              .map((c) => `r.${c}`)
              .join(", "),
          )}, b.owner_id
          FROM automation_runs r JOIN bots b ON b.id = r.bot_id WHERE r.id = ${runId}`.pipe(Effect.orDie)
        if (!run) return null
        const wire = toRun(run)
        yield* events.publish([asPerson(run.ownerId)], { _tag: "AutomationRunUpserted", run: wire })
        return wire
      })

      /** The automation, if `me` owns its Bot; NotFound for anyone else so ids leak nothing. */
      const requireMine = Effect.fnUntraced(function* (me: PersonId, id: AutomationId) {
        const row = yield* rowOf(id)
        if (!row || row.ownerId !== me) return yield* new NotFound({ what: "automation", id })
        return row
      })

      /** Checks a draft against the database: zone, target, event Group, time. */
      const validate = Effect.fnUntraced(function* (
        bot: { id: BotId; ownerId: string },
        draft: AutomationDraft,
        t: number,
      ) {
        if (!knownZone(draft.timeZone)) return yield* new Invalid({ message: "That isn't a time zone" })
        if (draft.when._tag === "once" && draft.enabled && draft.when.at <= t)
          return yield* new Invalid({ message: "Pick a time in the future" })
        if (draft.target._tag === "in-place" && draft.when._tag !== "event" && draft.when._tag !== "connection")
          return yield* new Invalid({ message: "Only an event can answer where it happened" })
        if (draft.target._tag === "bot-chat" && (yield* bots.load(bot.id))?.kind === "group")
          return yield* new Invalid({ message: "This Bot has no Bot Chat: pick a room of its Group" })
        if (draft.target._tag === "conversation") {
          // A conversation the Bot is in and its owner is in too (the owner allowed it by being there).
          const [ok] = yield* sql<{ bot: boolean; owner: boolean }>`
            SELECT EXISTS (SELECT 1 FROM participants WHERE conversation_id = ${draft.target.conversationId} AND member_id = ${bot.id}) AS bot,
                   ${workspace.conversationShown(sql`${draft.target.conversationId}`)} AND EXISTS (
                     SELECT 1 FROM participants WHERE conversation_id = ${draft.target.conversationId} AND member_id = ${bot.ownerId}) AS owner`.pipe(
            Effect.orDie,
          )
          if (!ok?.bot || !ok.owner) return yield* new Invalid({ message: "The Bot can only post where you both are" })
        }
        if (draft.when._tag === "event") {
          const { groupId, roomId } = draft.when
          const [member] = yield* sql`
            SELECT 1 FROM group_members WHERE group_id = ${groupId} AND member_id = ${bot.id}`.pipe(Effect.orDie)
          if (!member) return yield* new Invalid({ message: "Add the Bot to the Group first" })
          if (roomId !== null) {
            const [room] = yield* sql`SELECT 1 FROM rooms WHERE id = ${roomId} AND group_id = ${groupId}`.pipe(
              Effect.orDie,
            )
            if (!room) return yield* new Invalid({ message: "That room isn't in the Group" })
          }
          // The owner reads what the Bot is told about an event: only rooms they can view themselves.
          const mayView = yield* permissions.overview(groupId as GroupId, bot.ownerId).pipe(
            Effect.map((o) =>
              roomId !== null
                ? (o.rooms.get(roomId as RoomId)?.includes("ViewRoom") ?? false)
                : [...o.rooms.values()].every((set) => set.includes("ViewRoom")),
            ),
            Effect.orElseSucceed(() => false),
          )
          const [ownerIn] = yield* sql`
            SELECT 1 FROM group_members WHERE group_id = ${groupId} AND member_id = ${bot.ownerId}`.pipe(Effect.orDie)
          if (!ownerIn || !mayView)
            return yield* new Invalid({
              message:
                roomId !== null
                  ? "You can only watch a room you can see yourself"
                  : "You can only watch every room of a Group when you can see them all; pick a room",
            })
        }
      })

      /** When it fires first: the next tick from now, moved into its active hours for a repeat. */
      const firstAt = (draft: AutomationDraft, t: number): number | null => {
        if (!draft.enabled) return null
        const at = nextAt(draft.when, t, draft.timeZone)
        if (at === null || draft.when._tag === "once" || draft.when._tag === "weekly") return at
        return nextOpen(draft.activeHours, at, draft.timeZone) ?? at
      }

      const write = Effect.fnUntraced(function* (
        bot: { id: BotId; ownerId: string },
        id: AutomationId | null,
        draft: AutomationDraft,
        createdBy: "owner" | "bot",
      ) {
        const t = yield* now
        yield* validate(bot, draft, t)
        const next = firstAt(draft, t)
        const webhook = draft.when._tag === "webhook"
        if (id === null) {
          const [{ n } = { n: 0 }] = yield* sql<{ n: number }>`
            SELECT count(*)::int AS n FROM automations WHERE bot_id = ${bot.id} AND created_by = ${createdBy}`.pipe(
            Effect.orDie,
          )
          const cap = createdBy === "owner" ? MAX_AUTOMATIONS_PER_BOT : MAX_BOT_MADE_AUTOMATIONS
          if (n >= cap) return yield* new Invalid({ message: `A Bot can have at most ${cap} of these automations` })
          const newIdValue = newId("au")
          yield* sql`
            INSERT INTO automations (id, bot_id, name, enabled, when_json, prompt, target_json, active_hours, time_zone,
                                     thread, skip_if_nothing_new, created_by, next_at, webhook_secret, created_at)
            VALUES (${newIdValue}, ${bot.id}, ${draft.name}, ${draft.enabled}, ${JSON.stringify(draft.when)}::jsonb,
                    ${draft.prompt}, ${JSON.stringify(draft.target)}::jsonb,
                    ${draft.activeHours === null ? null : JSON.stringify(draft.activeHours)}::jsonb, ${draft.timeZone},
                    ${draft.thread}, ${draft.skipIfNothingNew}, ${createdBy}, ${next},
                    ${webhook ? randomToken() : null}, ${t})`.pipe(Effect.orDie)
          return (yield* rowOf(newIdValue))!
        }
        // A change starts over: no failures, no back-off, and a webhook keeps its secret.
        yield* sql`
          UPDATE automations SET name = ${draft.name}, enabled = ${draft.enabled}, when_json = ${JSON.stringify(draft.when)}::jsonb,
            prompt = ${draft.prompt}, target_json = ${JSON.stringify(draft.target)}::jsonb,
            active_hours = ${draft.activeHours === null ? null : JSON.stringify(draft.activeHours)}::jsonb,
            time_zone = ${draft.timeZone}, thread = ${draft.thread}, skip_if_nothing_new = ${draft.skipIfNothingNew},
            next_at = ${next}, failures = 0, silent_streak = 0,
            webhook_secret = CASE WHEN ${webhook} THEN COALESCE(webhook_secret, ${randomToken()}) END
          WHERE id = ${id}`.pipe(Effect.orDie)
        return (yield* rowOf(id))!
      })

      const list = Effect.fn("AutomationService.list")(function* (me: PersonId, botId: BotId) {
        yield* bots.requireOwner(me, botId)
        const rows = yield* sql<AutomationRow>`
          SELECT ${sql.unsafe(AUTOMATION_COLUMNS)} FROM ${sql.unsafe(AUTOMATION_FROM)}
          WHERE au.bot_id = ${botId} ORDER BY au.created_at, au.id`.pipe(Effect.orDie)
        return rows.map(forOwner)
      })

      const saveQuietly = Effect.fn("AutomationService.saveQuietly")(function* (
        me: PersonId,
        botId: BotId,
        id: AutomationId | null,
        draft: AutomationDraft,
      ) {
        const bot = yield* bots.requireOwner(me, botId)
        if (id !== null) {
          const row = yield* requireMine(me, id)
          if (row.botId !== botId) return yield* new NotFound({ what: "automation", id })
        }
        return yield* write({ id: botId, ownerId: bot.ownerId }, id, draft, "owner")
      })

      const save = Effect.fn("AutomationService.save")(function* (
        me: PersonId,
        botId: BotId,
        id: AutomationId | null,
        draft: AutomationDraft,
      ) {
        const row = yield* saveQuietly(me, botId, id, draft)
        yield* publishUpserted(row)
        return forOwner(row)
      })

      const removeRow = Effect.fnUntraced(function* (row: AutomationRow) {
        yield* sql`DELETE FROM automations WHERE id = ${row.id}`.pipe(Effect.orDie)
        yield* events.publish([asPerson(row.ownerId)], {
          _tag: "AutomationRemoved",
          id: row.id as AutomationId,
          botId: row.botId as BotId,
        })
      })

      const remove = Effect.fn("AutomationService.remove")(function* (me: PersonId, id: AutomationId) {
        yield* removeRow(yield* requireMine(me, id))
      })

      const runs = Effect.fn("AutomationService.runs")(function* (
        me: PersonId,
        id: AutomationId,
        before: number | null,
      ) {
        yield* requireMine(me, id)
        const rows = yield* sql<RunRow>`
          SELECT ${sql.unsafe(RUN_COLUMNS)} FROM automation_runs
          WHERE automation_id = ${id} AND (${before}::double precision IS NULL OR started_at < ${before})
          ORDER BY started_at DESC, id DESC LIMIT ${RUNS_PAGE}`.pipe(Effect.orDie)
        return rows.map(toRun)
      })

      const rotateWebhook = Effect.fn("AutomationService.rotateWebhook")(function* (me: PersonId, id: AutomationId) {
        const row = yield* requireMine(me, id)
        if (JSON.parse(row.whenJson)._tag !== "webhook")
          return yield* new Invalid({ message: "Only a webhook automation has a URL" })
        yield* sql`UPDATE automations SET webhook_secret = ${randomToken()} WHERE id = ${id}`.pipe(Effect.orDie)
        const next = (yield* rowOf(id))!
        yield* publishUpserted(next)
        return forOwner(next)
      })

      const inGroupList = Effect.fn("AutomationService.inGroup")(function* (me: PersonId, groupId: GroupId) {
        yield* permissions.require(inGroup(groupId), me, "ManageGroup")
        const rows = yield* sql<AutomationRow>`
          SELECT ${sql.unsafe(AUTOMATION_COLUMNS)} FROM ${sql.unsafe(AUTOMATION_FROM)}
          WHERE au.when_json ->> 'groupId' = ${groupId}
             OR au.target_json ->> 'conversationId' IN (SELECT conversation_id FROM rooms WHERE group_id = ${groupId})
          ORDER BY au.created_at, au.id`.pipe(Effect.orDie)
        // Only a Bot's owner gets its webhook URL.
        return rows.map((r) => toAutomation(r, r.ownerId === me ? publicUrl : null))
      })

      const activity = Effect.fn("AutomationService.activity")(function* (me: PersonId, botId: BotId) {
        yield* bots.requireOwner(me, botId)
        const running = yield* sql<RunRow>`
          SELECT ${sql.unsafe(RUN_COLUMNS)} FROM automation_runs
          WHERE bot_id = ${botId} AND outcome IN ('queued', 'running') ORDER BY started_at`.pipe(Effect.orDie)
        const upcoming = yield* sql<{ id: string; name: string; nextAt: number }>`
          SELECT id, name, next_at FROM automations WHERE bot_id = ${botId} AND enabled AND next_at IS NOT NULL
          ORDER BY next_at LIMIT ${ACTIVITY_LIMIT}`.pipe(Effect.orDie)
        const recent = yield* sql<RunRow>`
          SELECT ${sql.unsafe(RUN_COLUMNS)} FROM automation_runs
          WHERE bot_id = ${botId} AND outcome NOT IN ('queued', 'running')
          ORDER BY started_at DESC, id DESC LIMIT ${ACTIVITY_LIMIT}`.pipe(Effect.orDie)
        return {
          botId,
          running: running.map(toRun),
          upcoming: upcoming.map((u) => ({ automationId: u.id as AutomationId, name: u.name, at: u.nextAt })),
          recent: recent.map(toRun),
          // The handler fills these from TeamRunService (a service here can't depend on it).
          teamRuns: [],
        } satisfies AgentActivity
      })

      const botNotes = (botId: BotId, groupId: GroupId | null) =>
        (groupId === null
          ? sql<{ notes: string }>`SELECT notes FROM bots WHERE id = ${botId}`
          : sql<{ notes: string }>`SELECT notes FROM bot_places WHERE bot_id = ${botId} AND group_id = ${groupId}`
        ).pipe(
          Effect.map((rows) => rows[0]?.notes ?? ""),
          Effect.orDie,
        )

      const requireInside = Effect.fnUntraced(function* (botId: BotId, groupId: GroupId) {
        const [inside] = yield* sql`
          SELECT 1 FROM group_members WHERE group_id = ${groupId} AND member_id = ${botId}
            AND ${workspace.groupShown(sql`group_id`)}`.pipe(Effect.orDie)
        if (!inside) return yield* new Invalid({ message: "This Bot isn't in the Group" })
      })

      const setBotNotes = Effect.fn("AutomationService.setBotNotes")(function* (
        botId: BotId,
        groupId: GroupId | null,
        notes: string,
      ) {
        if (notes.length > MAX_NOTES_LENGTH)
          return yield* new Invalid({ message: `Notes can be at most ${MAX_NOTES_LENGTH} characters` })
        if (groupId === null) return yield* sql`UPDATE bots SET notes = ${notes} WHERE id = ${botId}`.pipe(Effect.orDie)
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* lockBots(sql, botId)
              yield* requireInside(botId, groupId)
              yield* sql`INSERT INTO bot_places (bot_id, group_id, notes) VALUES (${botId}, ${groupId}, ${notes})
                         ON CONFLICT (bot_id, group_id) DO UPDATE SET notes = EXCLUDED.notes`
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
      })

      const notes = Effect.fn("AutomationService.notes")(function* (
        me: PersonId,
        botId: BotId,
        groupId: GroupId | null,
      ) {
        yield* bots.requireOwner(me, botId)
        if (groupId !== null) yield* requireInside(botId, groupId)
        return yield* botNotes(botId, groupId)
      })

      const setNotes = Effect.fn("AutomationService.setNotes")(function* (
        me: PersonId,
        botId: BotId,
        groupId: GroupId | null,
        text: string,
      ) {
        yield* bots.requireOwner(me, botId)
        yield* setBotNotes(botId, groupId, text)
      })

      const defaultTarget = Effect.fn("AutomationService.defaultTarget")(function* (botId: BotId) {
        if ((yield* bots.load(botId))?.kind !== "group") return { _tag: "bot-chat" } satisfies AutomationTarget
        const conversationId = yield* defaultRoom(sql, botId)
        if (conversationId === null) return yield* new Invalid({ message: "Its Group has no room you both see" })
        return { _tag: "conversation", conversationId } satisfies AutomationTarget
      })

      const updateBot = Effect.fn("AutomationService.updateBot")(function* (
        me: PersonId,
        botId: BotId,
        change: {
          readonly initiative?: Initiative
          readonly gates?: Gates
          readonly gatesFollowMode?: boolean
          readonly role?: string
          readonly askAccess?: AskAccess
          readonly teamLimits?: TeamLimits
        },
      ) {
        yield* bots.requireOwner(me, botId)
        if (change.initiative !== undefined)
          yield* sql`UPDATE bots SET initiative = ${change.initiative} WHERE id = ${botId}`.pipe(Effect.orDie)
        if (change.gates !== undefined || change.gatesFollowMode !== undefined) {
          // Gates from an app too old to say otherwise were set by hand: what it shows is what holds.
          const follow = change.gatesFollowMode ?? false
          const gates = change.gates ? JSON.stringify(change.gates) : null
          yield* sql`UPDATE bots SET gates = COALESCE(${gates}::jsonb, gates), gates_follow_mode = ${follow} WHERE id = ${botId}`.pipe(
            Effect.orDie,
          )
        }
        // Role, who may ask it, and its run limits belong to the teams slice.
        yield* updateTeamSettings(botId, {
          ...(change.role !== undefined ? { role: change.role } : {}),
          ...(change.askAccess !== undefined ? { askAccess: change.askAccess } : {}),
          ...(change.teamLimits !== undefined ? { teamLimits: change.teamLimits } : {}),
        }).pipe(Effect.provideService(SqlClient.SqlClient, sql))
        return yield* bots.announce(botId)
      })

      const queueRun = Effect.fn("AutomationService.queueRun")(function* (id: AutomationId, run: NewRun) {
        const t = yield* now
        const runId = newId("ar")
        const rows = yield* sql`
          INSERT INTO automation_runs (id, automation_id, bot_id, outcome, reason, payload, place_conversation_id,
                                       place_thread_root_id, late, due_at, started_at)
          SELECT ${runId}, id, bot_id, 'queued', ${run.reason}, ${run.payload ?? null}, ${run.placeConversationId ?? null},
                 ${run.placeThreadRootId ?? null}, ${run.late ?? false}, ${run.dueAt ?? t}, ${t}
          FROM automations WHERE id = ${id} AND enabled RETURNING id`.pipe(Effect.orDie)
        if (rows.length === 0) return null
        return yield* publishRun(runId)
      })

      const runNow = Effect.fn("AutomationService.runNow")(function* (
        me: PersonId,
        id: AutomationId,
        sample: string | null,
      ) {
        yield* requireMine(me, id)
        const t = yield* now
        const runId = newId("ar")
        // "Run now" fires even when the automation is off.
        yield* sql`
          INSERT INTO automation_runs (id, automation_id, bot_id, outcome, reason, payload, due_at, started_at)
          SELECT ${runId}, id, bot_id, 'queued', 'Run now', ${sample}, ${t}, ${t} FROM automations WHERE id = ${id}`.pipe(
          Effect.orDie,
        )
        return (yield* publishRun(runId))!
      })

      const startRun = Effect.fn("AutomationService.startRun")(function* (runId: AutomationRunId, turnId: TurnId) {
        yield* sql`UPDATE automation_runs SET turn_id = ${turnId} WHERE id = ${runId}`.pipe(Effect.orDie)
        yield* publishRun(runId)
      })

      const beginRun = Effect.fn("AutomationService.beginRun")(function* (runId: AutomationRunId) {
        const t = yield* now
        yield* sql`
          UPDATE automation_runs SET outcome = 'running', late = late OR ${t} - due_at > ${LATE_AFTER_MS}
          WHERE id = ${runId} AND outcome = 'queued'`.pipe(Effect.orDie)
        yield* publishRun(runId)
      })

      const finishRun = Effect.fn("AutomationService.finishRun")(function* (runId: AutomationRunId, end: RunEnd) {
        const t = yield* now
        const [run] = yield* sql<{ automationId: string; late: boolean; endedAt: number | null; startedAt: number }>`
          SELECT automation_id, late, ended_at, started_at FROM automation_runs WHERE id = ${runId}`.pipe(Effect.orDie)
        if (!run || run.endedAt !== null) return
        // A run that started long after it was due was missed, then caught up: one run for all of it.
        const outcome: AutomationOutcome =
          run.late && (end.outcome === "posted" || end.outcome === "silent") ? "missed" : end.outcome
        yield* sql`
          UPDATE automation_runs SET outcome = ${outcome}, summary = COALESCE(${end.summary ?? null}, summary),
            message_id = COALESCE(${end.messageId ?? null}, message_id),
            conversation_id = COALESCE(${end.conversationId ?? null}, conversation_id), ended_at = ${t}
          WHERE id = ${runId}`.pipe(Effect.orDie)
        const row = yield* rowOf(run.automationId)
        if (row) {
          const failed = end.outcome === "failed"
          const failures = failed ? row.failures + 1 : end.outcome === "skipped" ? row.failures : 0
          const streak =
            end.outcome === "silent" ? row.silentStreak + 1 : end.outcome === "posted" ? 0 : row.silentStreak
          const off = failed && failures >= AUTOMATION_FAILURE_LIMIT
          const when = JSON.parse(row.whenJson) as Automation["when"]
          // A check-in's next tick follows its back-off, counted from this run.
          const next =
            off || !row.enabled
              ? null
              : when._tag === "check-in" && streak !== row.silentStreak
                ? nextAt(when, t, row.timeZone, streak)
                : row.nextAt
          yield* sql`
            UPDATE automations SET last_run_at = ${run.startedAt}, last_outcome = ${outcome}, failures = ${failures},
              silent_streak = ${streak}, next_at = ${next}, enabled = enabled AND NOT ${off}
            WHERE id = ${row.id}`.pipe(Effect.orDie)
          const after = (yield* rowOf(row.id))!
          yield* publishUpserted(after)
          if (off) {
            const owner = asPerson(row.ownerId)
            const words = `"${row.name}" was turned off after ${AUTOMATION_FAILURE_LIMIT} failed runs in a row`
            // The owner hears it in the Bot's chat; a "group" Bot has none, and its room needn't know: their Inbox.
            if ((yield* bots.load(row.botId as BotId))?.kind === "group") {
              yield* tellOwner(
                { inbox, events },
                owner,
                row.botId as BotId,
                words,
                yield* defaultRoom(sql, row.botId as BotId),
              )
              return yield* publishRun(runId).pipe(Effect.asVoid)
            }
            const chat = yield* conversations.openBotChat(owner, row.botId as BotId)
            yield* messages
              .send({
                conversationId: chat.id,
                authorId: row.botId,
                body: words,
                clientId: null,
                threadRootId: null,
                alsoSentToRoom: false,
                kind: "system",
                ref: "automation-off",
              })
              .pipe(Effect.ignoreCause)
          }
        }
        yield* publishRun(runId)
      })

      const listForBot = Effect.fn("AutomationService.listForBot")(function* (botId: BotId) {
        const rows = yield* sql<AutomationRow>`
          SELECT ${sql.unsafe(AUTOMATION_COLUMNS)} FROM ${sql.unsafe(AUTOMATION_FROM)}
          WHERE au.bot_id = ${botId} ORDER BY au.created_at, au.id`.pipe(Effect.orDie)
        // The Bot never sees a webhook secret.
        return rows.map((r) => toAutomation(r, null))
      })

      const createByBot = Effect.fn("AutomationService.createByBot")(function* (botId: BotId, draft: AutomationDraft) {
        const [bot] = yield* sql<{ ownerId: string; initiative: string }>`
          SELECT owner_id, initiative FROM bots WHERE id = ${botId}`.pipe(Effect.orDie)
        if (!bot) return yield* new Forbidden({ message: "Unknown Bot" })
        if (bot.initiative !== "full")
          return yield* new Forbidden({ message: "Your owner hasn't let you make your own automations (initiative)" })
        if (draft.when._tag === "event" || draft.when._tag === "webhook" || draft.when._tag === "connection")
          return yield* new Invalid({ message: "You can make only once, weekly, interval or check-in automations" })
        const row = yield* write({ id: botId, ownerId: bot.ownerId }, null, draft, "bot")
        yield* publishUpserted(row)
        return toAutomation(row, null)
      })

      const cancelByBot = Effect.fn("AutomationService.cancelByBot")(function* (botId: BotId, id: AutomationId) {
        const row = yield* rowOf(id)
        if (!row || row.botId !== botId) return yield* new NotFound({ what: "automation", id })
        if (row.createdBy !== "bot")
          return yield* new Forbidden({ message: "You can cancel only automations you made" })
        yield* removeRow(row)
      })

      const wakeDone = Effect.fn("AutomationService.wakeDone")(function* (
        botId: BotId,
        runId: AutomationRunId,
        done: {
          readonly notify: boolean
          readonly summary?: string | undefined
          readonly scratch?: string | undefined
        },
      ) {
        if (done.scratch !== undefined && done.scratch.length > MAX_SCRATCH_LENGTH)
          return yield* new Invalid({ message: `scratch can be at most ${MAX_SCRATCH_LENGTH} characters` })
        const [run] = yield* sql<{ automationId: string; origin: Origin | null }>`
          UPDATE automation_runs r SET notify = ${done.notify}, summary = COALESCE(${done.summary?.slice(0, 500) ?? null}, summary)
          WHERE id = ${runId} AND bot_id = ${botId} AND ended_at IS NULL RETURNING automation_id,
            (SELECT t.origin FROM bot_turns t WHERE t.id = r.turn_id) AS origin`.pipe(Effect.orDie)
        if (!run) return yield* new NotFound({ what: "run", id: runId })
        // What a run with someone else's words keeps never reaches a run of the owner's, nor one visitor's another's.
        const kept = run.origin === null ? null : scratchOf(run.origin)
        if (done.scratch !== undefined && kept !== null)
          yield* sql`UPDATE automations SET ${sql(kept)} = ${done.scratch} WHERE id = ${run.automationId}`.pipe(
            Effect.orDie,
          )
      })

      /** The automation behind a webhook URL; null for a wrong one, and while its Bot's owner is out of the workspace. */
      const hookRow = Effect.fnUntraced(function* (id: string, secret: string) {
        const row = yield* rowOf(id)
        if (!row || row.webhookSecret === null || !sameSecret(row.webhookSecret, secret)) return null
        return (yield* workspace.allowed(asPerson(row.ownerId))) ? row : null
      })

      const webhook = Effect.fn("AutomationService.webhook")(function* (id: string, secret: string, body: string) {
        const row = yield* hookRow(id, secret)
        if (!row) return { result: "not-found" as WebhookResult, runId: null }
        if (!row.enabled) return { result: "off" as WebhookResult, runId: null }
        const t = yield* now
        // One run per WEBHOOK_EVERY_MS: the update that moves the stamp wins; a racing second one changes nothing.
        const moved = yield* sql`
          UPDATE automations SET last_webhook_at = ${t}
          WHERE id = ${id} AND (last_webhook_at IS NULL OR last_webhook_at <= ${t - WEBHOOK_EVERY_MS}) RETURNING id`.pipe(
          Effect.orDie,
        )
        if (moved.length === 0) return { result: "rate-limited" as WebhookResult, runId: null }
        const run = yield* queueRun(id as AutomationId, { reason: "Webhook", payload: body })
        return { result: (run ? "accepted" : "off") as WebhookResult, runId: run?.id ?? null }
      })

      const knowsWebhook = (id: string, secret: string) => Effect.map(hookRow(id, secret), (row) => row !== null)

      const load = (id: AutomationId) => Effect.map(rowOf(id), (r) => (r ? forOwner(r) : null))

      const announce = Effect.fn("AutomationService.announce")(function* (botId: BotId) {
        const rows = yield* sql<AutomationRow>`
          SELECT ${sql.unsafe(AUTOMATION_COLUMNS)} FROM ${sql.unsafe(AUTOMATION_FROM)} WHERE au.bot_id = ${botId}`.pipe(
          Effect.orDie,
        )
        yield* Effect.forEach(rows, publishUpserted, { discard: true })
      })

      return AutomationService.of({
        announce,
        defaultTarget,
        list,
        save,
        saveQuietly,
        remove,
        runs,
        rotateWebhook,
        inGroup: inGroupList,
        activity,
        notes,
        setNotes,
        updateBot,
        runNow,
        listForBot,
        createByBot,
        cancelByBot,
        botNotes,
        setBotNotes,
        wakeDone,
        queueRun,
        startRun,
        beginRun,
        finishRun,
        knowsWebhook,
        webhook,
        load,
      })
    }),
  )
}
