import { Effect, Schema } from "effect"
import { BotId, ConversationId, GroupId, MemberId, MessageId, Millis, PersonId, RoomId, TurnId } from "./ids.ts"
import { ClockTime, ScheduleWindow, Weekday } from "./statusRules.ts"

// Proactive Bots (specs/bot-platform/SPEC.md): six building blocks every use case is made of.
//   Automations  When → Bot → Where: schedules, check-ins, Group events, webhooks, outside conversations.
//   Teams        Bots @mention each other inside a run with limits; every step runs at the starter's level.
//   Gates        "Ask before…" by kind of action, on every run.
//   Connections  An outside service (webhook, email, Telegram, web chat) plugged into a Group Room.
//   Visibility   In a Room with outside people: a reply goes out, an internal note never does.
//   Ownership    A Thread has an owner (a Bot or a person); "Take over" stops the Bot answering there.
// Templates are client-side bundles of these (packages/client/src/agentTemplates.ts).

// ---- ids ---------------------------------------------------------------------------------------------------

/** An automation (`au_…`). */
export const AutomationId = Schema.String.pipe(Schema.brand("AutomationId"))
export type AutomationId = typeof AutomationId.Type
/** One time an automation fired (`ar_…`). */
export const AutomationRunId = Schema.String.pipe(Schema.brand("AutomationRunId"))
export type AutomationRunId = typeof AutomationRunId.Type
/** A team run: one chain of Bot-to-Bot handoffs that a person (or an automation) started (`tr_…`). */
export const TeamRunId = Schema.String.pipe(Schema.brand("TeamRunId"))
export type TeamRunId = typeof TeamRunId.Type
/** A Connection (`cn_…`). */
export const ConnectionId = Schema.String.pipe(Schema.brand("ConnectionId"))
export type ConnectionId = typeof ConnectionId.Type

/** An outside person's MemberId starts with `x_`: no account, no Group access, only their own Threads. */
export const isOutsideMember = (id: MemberId | string): boolean => id.startsWith("x_")

// ---- limits ------------------------------------------------------------------------------------------------

export const MAX_AUTOMATIONS_PER_BOT = 30
/** Automations a Bot may make for itself (on top of the owner's). */
export const MAX_BOT_MADE_AUTOMATIONS = 20
/** Shortest repeat for an interval or a check-in, in minutes. */
export const MIN_INTERVAL_MINUTES = 15
export const MAX_INTERVAL_MINUTES = 7 * 24 * 60
/** After this many failed runs in a row an automation pauses itself and tells the owner. */
export const AUTOMATION_FAILURE_LIMIT = 3
export const MAX_PROMPT_LENGTH = 4000
export const MAX_SCRATCH_LENGTH = 4000
export const MAX_NOTES_LENGTH = 20000
export const MAX_ROLE_LENGTH = 500
export const MAX_CONNECTIONS_PER_GROUP = 20

const Name = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(60))
const Minutes = Schema.Int.check(Schema.isBetween({ minimum: MIN_INTERVAL_MINUTES, maximum: MAX_INTERVAL_MINUTES }))

// ---- Automations -------------------------------------------------------------------------------------------

/** Group events an automation can wake on. */
export const GroupEventKind = Schema.Literals([
  /** Someone joined the Group. */
  "member-joined",
  /** A new top-level message (or a new forum Post) in the room. */
  "new-message",
  /** A Thread or forum Post was closed. */
  "thread-closed",
  /** A tag was added to a forum Post (`tag` narrows it). */
  "tag-added",
  /** A Thread or Post got no reply from a person for `idleMinutes`. */
  "no-reply",
])
export type GroupEventKind = typeof GroupEventKind.Type

export const AutomationTrigger = Schema.Union([
  /** Once, at a moment. A Bot's "wake me at 14:00" is this. */
  Schema.TaggedStruct("once", { at: Millis }),
  /** Every week on these days at this time, in the automation's time zone. Daily = all 7 days. */
  Schema.TaggedStruct("weekly", {
    days: Schema.Array(Weekday).check(Schema.isMinLength(1), Schema.isMaxLength(7)),
    time: ClockTime,
  }),
  /** Every N minutes. */
  Schema.TaggedStruct("interval", { minutes: Minutes }),
  /**
   * A check-in (a heartbeat): every N minutes the Bot looks at its prompt and scratch, and stays silent unless
   * something needs attention. Runs in a fresh T3 thread each time, so it stays cheap.
   */
  Schema.TaggedStruct("check-in", { minutes: Minutes }),
  /** Something happened in a Group. `roomId` null: any room the Bot is in. */
  Schema.TaggedStruct("event", {
    event: GroupEventKind,
    groupId: GroupId,
    roomId: Schema.NullOr(RoomId),
    tag: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(40))),
    idleMinutes: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 5, maximum: 10080 }))),
  }),
  /** A POST to the automation's own secret URL (`Automation.webhookUrl`). The body goes into the prompt. */
  Schema.TaggedStruct("webhook", {}),
  /** A new message from an outside person through a Connection. */
  Schema.TaggedStruct("connection", { connectionId: ConnectionId }),
])
export type AutomationTrigger = typeof AutomationTrigger.Type

/** Where a run's reply goes. */
export const AutomationTarget = Schema.Union([
  /** The Bot's chat with its owner (the default). */
  Schema.TaggedStruct("bot-chat", {}),
  /** A conversation the Bot is a member of and the owner allowed. */
  Schema.TaggedStruct("conversation", { conversationId: ConversationId }),
  /** In the Thread where the event happened (event, connection triggers). */
  Schema.TaggedStruct("in-place", {}),
  /** Nowhere: only the activity list shows the run. */
  Schema.TaggedStruct("quiet", {}),
])
export type AutomationTarget = typeof AutomationTarget.Type

export const AutomationThread = Schema.Literals([
  /** One T3 thread for every run: the Bot remembers its earlier runs. */
  "continue",
  /** A new T3 thread each run: cheaper, no memory beyond scratch and notes. */
  "fresh",
])
export type AutomationThread = typeof AutomationThread.Type

export const AutomationOutcome = Schema.Literals([
  "queued",
  "running",
  /** It posted something. */
  "posted",
  /** It ran and chose to stay quiet (`wake_done { notify: false }`). */
  "silent",
  /** Not run: outside active hours, Bot paused, initiative off, or the previous run still going. */
  "skipped",
  /** The Bot's computer was offline when it was due; it ran later, folded into one run. */
  "missed",
  "failed",
])
export type AutomationOutcome = typeof AutomationOutcome.Type

export const AutomationDraft = Schema.Struct({
  name: Name,
  enabled: Schema.Boolean,
  when: AutomationTrigger,
  /** What the Bot should do when woken, in its own words. */
  prompt: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_PROMPT_LENGTH)),
  target: AutomationTarget,
  /** Runs only inside this weekly window; null: any time. */
  activeHours: Schema.NullOr(ScheduleWindow),
  /** IANA zone for `weekly` and `activeHours`, e.g. "Asia/Riyadh". */
  timeZone: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
  thread: AutomationThread,
  /** Post nothing when the Bot finds nothing new (the silent default). */
  skipIfNothingNew: Schema.Boolean,
})
export type AutomationDraft = typeof AutomationDraft.Type

export const Automation = Schema.Struct({
  ...AutomationDraft.fields,
  id: AutomationId,
  botId: BotId,
  /** "bot": the Bot made it for itself with `automations_create`; the owner can still edit or delete it. */
  createdBy: Schema.Literals(["owner", "bot"]),
  /** The Bot's own notes for this automation, rewritten with `wake_done { scratch }` (OpenClaw's scratch). */
  scratch: Schema.String,
  /** When it fires next; null for event, webhook and connection triggers, and when off. */
  nextAt: Schema.NullOr(Millis),
  lastRunAt: Schema.NullOr(Millis),
  lastOutcome: Schema.NullOr(AutomationOutcome),
  /** Failed runs in a row; at AUTOMATION_FAILURE_LIMIT it turns itself off. */
  failures: Schema.Int,
  /** The secret URL for a `webhook` trigger. Sent only to the Bot's owner; null otherwise. */
  webhookUrl: Schema.NullOr(Schema.String),
  createdAt: Millis,
})
export type Automation = typeof Automation.Type

export const AutomationRun = Schema.Struct({
  id: AutomationRunId,
  automationId: AutomationId,
  botId: BotId,
  /** The Bot turn it started; null when skipped. */
  turnId: Schema.NullOr(TurnId),
  outcome: AutomationOutcome,
  /** Why it fired, in words: "Weekdays 9:00", "Omar joined", "Webhook". */
  reason: Schema.String,
  /** The message it posted, if any. */
  messageId: Schema.NullOr(MessageId),
  conversationId: Schema.NullOr(ConversationId),
  /** One line the Bot left (`wake_done { summary }`), or the error. */
  summary: Schema.NullOr(Schema.String),
  startedAt: Millis,
  endedAt: Schema.NullOr(Millis),
})
export type AutomationRun = typeof AutomationRun.Type

// ---- Bot settings for proactivity, teams and gates ---------------------------------------------------------

/** How much a Bot may do without being asked (Muse's frequency control). */
export const Initiative = Schema.Literals([
  /** Only replies; no automation runs. */
  "off",
  /** Only automations its owner made. */
  "schedules",
  /** Also check-ins and automations it makes for itself (follow-ups). */
  "full",
])
export type Initiative = typeof Initiative.Type

/** Which Bots may wake this one by @mention (a team handoff). */
export const AskAccess = Schema.Literals([
  "none",
  /** Bots with the same owner. */
  "mine",
  /** Any Bot that shares a Group with it. */
  "group",
])
export type AskAccess = typeof AskAccess.Type

export const GateLevel = Schema.Literals([
  "never",
  /** The Bot decides: it asks when it isn't sure (`approvals_request`). */
  "unsure",
  "always",
])
export type GateLevel = typeof GateLevel.Type

/** "Ask before…", by kind of action. Applies to every run of the Bot, whoever or whatever started it. */
export const Gates = Schema.Struct({
  /** A reply that leaves Nawah through a Connection (email, Telegram, web chat). */
  sendOutside: GateLevel,
  /** Running code or editing files on a run that an outside person or a webhook started. */
  outsideCode: GateLevel,
  /** Promising a date, a price or a feature (the Bot flags it with `approvals_request`). */
  promise: GateLevel,
  /** Spending money. */
  spend: GateLevel,
  /** Posting in a Group room without being asked (automations, check-ins). */
  proactivePost: GateLevel,
})
export type Gates = typeof Gates.Type

export const DEFAULT_GATES: Gates = {
  sendOutside: "unsure",
  outsideCode: "always",
  promise: "always",
  spend: "always",
  proactivePost: "never",
}

export const TeamLimits = Schema.Struct({
  /** Bot turns in one run before it stops and asks the person who started it. */
  steps: Schema.Int.check(Schema.isBetween({ minimum: 2, maximum: 40 })),
  /** Bots one message may wake. */
  botsPerMessage: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 })),
  /** Times two Bots may hand back and forth to each other in one run. */
  pingPong: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10 })),
})
export type TeamLimits = typeof TeamLimits.Type

export const DEFAULT_TEAM_LIMITS: TeamLimits = { steps: 12, botsPerMessage: 3, pingPong: 3 }

/** The Bot fields this spec adds, with defaults so an older server's Bot still decodes. */
export const BotAgentFields = {
  initiative: Initiative.pipe(Schema.withDecodingDefaultKey(Effect.succeed("schedules" as const))),
  /** One job, written as a routing rule; other Bots read it to decide whether to hand it work. */
  role: Schema.String.check(Schema.isMaxLength(MAX_ROLE_LENGTH)).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed("")),
  ),
  askAccess: AskAccess.pipe(Schema.withDecodingDefaultKey(Effect.succeed("mine" as const))),
  gates: Gates.pipe(Schema.withDecodingDefaultKey(Effect.succeed(DEFAULT_GATES))),
  teamLimits: TeamLimits.pipe(Schema.withDecodingDefaultKey(Effect.succeed(DEFAULT_TEAM_LIMITS))),
} as const

// ---- Teams -------------------------------------------------------------------------------------------------

export const TeamRunState = Schema.Literals([
  "running",
  "done",
  "stopped",
  /** Hit a limit (steps, ping-pong); waiting for the person to say go on. */
  "limit",
])
export type TeamRunState = typeof TeamRunState.Type

export const TeamStep = Schema.Struct({
  botId: BotId,
  turnId: TurnId,
  /** The Bot that handed this step on; null for the first step (a person asked). */
  askedBy: Schema.NullOr(BotId),
  messageId: Schema.NullOr(MessageId),
  state: Schema.String,
  startedAt: Millis,
  endedAt: Schema.NullOr(Millis),
})
export type TeamStep = typeof TeamStep.Type

export const TeamRun = Schema.Struct({
  id: TeamRunId,
  conversationId: ConversationId,
  /** The Thread it runs in (its root). */
  rootMessageId: MessageId,
  /** Whose level every step runs at: the person who started it, or an automation's Bot owner. */
  starterId: PersonId,
  state: TeamRunState,
  steps: Schema.Array(TeamStep),
  maxSteps: Schema.Int,
  startedAt: Millis,
  endedAt: Schema.NullOr(Millis),
})
export type TeamRun = typeof TeamRun.Type

/** A Bot another Bot may ask: what goes into the prompt's roster and `bots_roster`. */
export const RosterEntry = Schema.Struct({
  botId: BotId,
  handle: Schema.String,
  displayName: Schema.String,
  role: Schema.String,
})
export type RosterEntry = typeof RosterEntry.Type

// ---- Connections and outside people ------------------------------------------------------------------------

export const ConnectionKind = Schema.Literals(["webhook", "email", "telegram", "web-chat"])
export type ConnectionKind = typeof ConnectionKind.Type

export const ConnectionDraft = Schema.Struct({
  kind: ConnectionKind,
  name: Name,
  /** The room its conversations land in; a forum room makes one Post per outside person. */
  roomId: RoomId,
  enabled: Schema.Boolean,
  /** Telegram: the bot token from @BotFather. Never sent back. */
  secret: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
  /** Email: the From address replies go out as ("support@acme.com"). */
  fromAddress: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
})
export type ConnectionDraft = typeof ConnectionDraft.Type

export const Connection = Schema.Struct({
  id: ConnectionId,
  groupId: GroupId,
  roomId: RoomId,
  kind: ConnectionKind,
  name: Name,
  enabled: Schema.Boolean,
  /**
   * Where outside messages come in: the inbound URL (webhook, email provider's inbound hook), the Telegram bot's
   * @handle, or the web chat's embed script URL. Only Group admins get it; null for others.
   */
  address: Schema.NullOr(Schema.String),
  fromAddress: Schema.NullOr(Schema.String),
  /** Set when the last delivery or poll failed, in words. */
  lastError: Schema.NullOr(Schema.String),
  createdAt: Millis,
})
export type Connection = typeof Connection.Type

export const OutsideContact = Schema.Struct({
  /** `x_…` */
  id: MemberId,
  connectionId: ConnectionId,
  kind: ConnectionKind,
  name: Schema.String,
  /** The email address, Telegram @username or "Web visitor"; only Group members of the room see it. */
  address: Schema.String,
  createdAt: Millis,
})
export type OutsideContact = typeof OutsideContact.Type

/** Who sees a message in a Room with outside people. */
export const MessageVisibility = Schema.Literals(["all", "internal"])
export type MessageVisibility = typeof MessageVisibility.Type

/** Message fields this spec adds, with defaults so an older server's messages still decode. */
export const MessageAgentFields = {
  /** "internal": a note for the room's members; never sent through a Connection. */
  visibility: MessageVisibility.pipe(Schema.withDecodingDefaultKey(Effect.succeed("all" as const))),
  /** The Connection it came in through or went out through; null for plain Nawah messages. */
  via: Schema.NullOr(ConnectionKind).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** On a Bot reply woken by another Bot's @mention: that Bot (the "asked by" chip). */
  askedBy: Schema.NullOr(BotId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** On a Bot reply an automation started: the automation's name (the "Scheduled" / "Check-in" chip). */
  automation: Schema.NullOr(Schema.Struct({ id: AutomationId, name: Schema.String, kind: Schema.String })).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null)),
  ),
  /** On a Thread root: who handles it (a Bot or a person); null: nobody yet. A person owner keeps Bots quiet there. */
  threadOwner: Schema.NullOr(MemberId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
} as const

// ---- Activity ----------------------------------------------------------------------------------------------

/** The Bot's activity area: what it does now, what is scheduled, what it did. */
export const AgentActivity = Schema.Struct({
  botId: BotId,
  running: Schema.Array(AutomationRun),
  upcoming: Schema.Array(Schema.Struct({ automationId: AutomationId, name: Schema.String, at: Millis })),
  recent: Schema.Array(AutomationRun),
  teamRuns: Schema.Array(TeamRun),
})
export type AgentActivity = typeof AgentActivity.Type

/** The values an older server leaves out: for code that builds a Bot or a Message by hand (fakes, tests, rows). */
export const BOT_AGENT_DEFAULTS = {
  initiative: "schedules" as Initiative,
  role: "",
  askAccess: "mine" as AskAccess,
  gates: DEFAULT_GATES,
  teamLimits: DEFAULT_TEAM_LIMITS,
  gatesFollowMode: false,
}
export const MESSAGE_AGENT_DEFAULTS = {
  hidden: false,
  visibility: "all" as MessageVisibility,
  via: null,
  askedBy: null,
  automation: null,
  threadOwner: null,
}
