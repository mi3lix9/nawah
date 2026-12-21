import {
  AutomationTarget,
  AutomationTrigger,
  ScheduleWindow,
  type Automation,
  type AutomationId,
  type AutomationOutcome,
  type AutomationRun,
  type AutomationRunId,
  type BotId,
  type ConversationId,
  type MessageId,
  type TurnId,
} from "@nawah/contracts"
import { Schema } from "effect"

// Automation rows as stored (migration 0037) and their wire shapes.

const decodeWhen = Schema.decodeUnknownSync(AutomationTrigger)
const decodeTarget = Schema.decodeUnknownSync(AutomationTarget)
const decodeWindow = Schema.decodeUnknownSync(Schema.NullOr(ScheduleWindow))

export interface AutomationRow {
  readonly id: string
  readonly botId: string
  readonly ownerId: string
  readonly name: string
  readonly enabled: boolean
  readonly whenJson: string
  readonly prompt: string
  readonly targetJson: string
  readonly activeHours: string | null
  readonly timeZone: string
  readonly thread: string
  readonly skipIfNothingNew: boolean
  readonly createdBy: string
  readonly scratch: string
  readonly nextAt: number | null
  readonly lastRunAt: number | null
  readonly lastOutcome: string | null
  readonly failures: number
  readonly silentStreak: number
  readonly webhookSecret: string | null
  readonly createdAt: number
}

/** jsonb is read as text: the client's camelCase transform must not touch `_tag`. */
export const AUTOMATION_COLUMNS = `au.id, au.bot_id, b.owner_id, au.name, au.enabled, au.when_json::text AS when_json, au.prompt,
  au.target_json::text AS target_json, au.active_hours::text AS active_hours, au.time_zone, au.thread,
  au.skip_if_nothing_new, au.created_by, au.scratch, au.next_at, au.last_run_at, au.last_outcome, au.failures,
  au.silent_streak, au.webhook_secret, au.created_at`

/** `FROM automations au JOIN bots b ...`, for AUTOMATION_COLUMNS. */
export const AUTOMATION_FROM = "automations au JOIN bots b ON b.id = au.bot_id"

export const webhookPath = (id: string, secret: string) => `/api/hooks/automations/${id}/${secret}`

/** The wire shape. `publicUrl` set: the viewer is the Bot's owner and gets the webhook URL. */
export const toAutomation = (r: AutomationRow, publicUrl: string | null): Automation => ({
  id: r.id as AutomationId,
  botId: r.botId as BotId,
  name: r.name,
  enabled: r.enabled,
  when: decodeWhen(JSON.parse(r.whenJson)),
  prompt: r.prompt,
  target: decodeTarget(JSON.parse(r.targetJson)),
  activeHours: decodeWindow(r.activeHours === null ? null : JSON.parse(r.activeHours)),
  timeZone: r.timeZone,
  thread: r.thread as Automation["thread"],
  skipIfNothingNew: r.skipIfNothingNew,
  createdBy: r.createdBy as Automation["createdBy"],
  scratch: r.scratch,
  nextAt: r.enabled ? r.nextAt : null,
  lastRunAt: r.lastRunAt,
  lastOutcome: r.lastOutcome as AutomationOutcome | null,
  failures: r.failures,
  webhookUrl:
    publicUrl !== null && r.webhookSecret !== null ? `${publicUrl}${webhookPath(r.id, r.webhookSecret)}` : null,
  createdAt: r.createdAt,
})

export interface RunRow {
  readonly id: string
  readonly automationId: string
  readonly botId: string
  readonly turnId: string | null
  readonly outcome: string
  readonly reason: string
  readonly messageId: string | null
  readonly conversationId: string | null
  readonly summary: string | null
  readonly startedAt: number
  readonly endedAt: number | null
}

export const RUN_COLUMNS =
  "id, automation_id, bot_id, turn_id, outcome, reason, message_id, conversation_id, summary, started_at, ended_at"

export const toRun = (r: RunRow): AutomationRun => ({
  id: r.id as AutomationRunId,
  automationId: r.automationId as AutomationId,
  botId: r.botId as BotId,
  turnId: r.turnId as TurnId | null,
  outcome: r.outcome as AutomationOutcome,
  reason: r.reason,
  messageId: r.messageId as MessageId | null,
  conversationId: r.conversationId as ConversationId | null,
  summary: r.summary,
  startedAt: r.startedAt,
  endedAt: r.endedAt,
})
