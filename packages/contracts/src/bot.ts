import { Effect, Schema } from "effect"
import {
  ApprovalId,
  ApprovalRuleId,
  BotId,
  ConnectorId,
  ConversationId,
  MemberId,
  MessageId,
  Millis,
  PersonId,
  T3ProjectId,
  T3RequestId,
  T3ThreadId,
  TurnId,
} from "./ids.ts"
import { DisplayName, Handle } from "./person.ts"

export const ReplyIn = Schema.Literals(["mention", "mention-or-reply"])
export type ReplyIn = typeof ReplyIn.Type

/**
 * How a bot-chat runs: "threads", every new message is its own thread and T3 thread (a task list);
 * "single", one conversation in the main flow, all turns in one T3 thread until "New conversation".
 */
export const ChatMode = Schema.Literals(["threads", "single"])
export type ChatMode = typeof ChatMode.Type

/**
 * Guest mode (Telegram's `supports_guest_queries`): who may @mention the Bot in a chat or room it is not a member of.
 * "off": nobody; "groups": people who share a Group with its owner; "everyone": anyone on the server.
 * A guest turn sees only the message that mentions it and the message that one replies to.
 */
export const GuestAccess = Schema.Literals(["off", "groups", "everyone"])
export type GuestAccess = typeof GuestAccess.Type

/** T3's runtime modes (permission levels), strictest first. */
export const RuntimeMode = Schema.Literals(["approval-required", "auto-accept-edits", "auto", "full-access"])
export type RuntimeMode = typeof RuntimeMode.Type

/** A T3 model: the provider instance and the model slug, as T3's modelSelection names them. */
export const ModelSelection = Schema.Struct({ instanceId: Schema.String, model: Schema.String })
export type ModelSelection = typeof ModelSelection.Type

/** A model the Bot's machine offers, for the picker. */
export const T3Model = Schema.Struct({
  selection: ModelSelection,
  /** e.g. "Claude Opus 5.5" */
  label: Schema.String,
  /** The provider's display name, e.g. "Claude" or "Codex". */
  provider: Schema.String,
  /** The modes this provider supports; T3 allows every mode when a provider lists none. */
  runtimeModes: Schema.Array(RuntimeMode),
})
export type T3Model = typeof T3Model.Type

export const Bot = Schema.Struct({
  id: BotId,
  ownerId: PersonId,
  handle: Handle,
  displayName: DisplayName,
  connectorId: ConnectorId,
  t3ProjectId: T3ProjectId,
  t3ProjectName: Schema.String,
  replyIn: ReplyIn,
  chatMode: ChatMode,
  /** A server from before guest mode sends no key: "off", so one old Bot doesn't fail the whole bootstrap. */
  guestAccess: GuestAccess.pipe(Schema.withDecodingDefaultKey(Effect.succeed("off" as const))),
  /** The permission mode asked for. A turn runs "full-access" when the model's provider has no "auto". */
  runtimeMode: RuntimeMode,
  /** null: the T3 project's default model. */
  model: Schema.NullOr(ModelSelection),
  /** When the photo last changed, null without one. Also the cache key for `accounts.photo`. */
  photoUpdatedAt: Schema.NullOr(Millis),
  createdAt: Millis,
})
export type Bot = typeof Bot.Type

export const BotState = Schema.Literals(["idle", "working", "needs-you", "off"])
export type BotState = typeof BotState.Type

export const BotStatus = Schema.Struct({
  botId: BotId,
  state: BotState,
  /** Words for the header, e.g. "Running tests" or "2 waiting". */
  detail: Schema.NullOr(Schema.String),
})
export type BotStatus = typeof BotStatus.Type

export const TurnState = Schema.Literals([
  "queued",
  "starting",
  "running",
  "awaiting-approval",
  "completed",
  "failed",
  "stopped",
  "interrupted",
])
export type TurnState = typeof TurnState.Type

export const BotTurn = Schema.Struct({
  id: TurnId,
  botId: BotId,
  conversationId: ConversationId,
  triggerMessageId: MessageId,
  /** The Bot's reply message, filled while streaming. */
  replyMessageId: Schema.NullOr(MessageId),
  t3ThreadId: Schema.NullOr(T3ThreadId),
  state: TurnState,
  startedAt: Millis,
  endedAt: Schema.NullOr(Millis),
})
export type BotTurn = typeof BotTurn.Type

export const StepKind = Schema.Literals(["tool", "command", "file", "search", "thinking", "info", "error"])
export type StepKind = typeof StepKind.Type

export const TurnStep = Schema.Struct({
  kind: StepKind,
  title: Schema.String,
  detail: Schema.NullOr(Schema.String),
})
export type TurnStep = typeof TurnStep.Type

/** The largest HTML page a Bot can show, in characters (T3 Code's `html_render` allows 512 000). */
export const MAX_HTML = 512_000

/**
 * A page a Bot's agent rendered with T3 Code's `html_render`. Shown in the chat inside a sandboxed
 * iframe (opaque origin, scripts only, no network), never as part of the app's own DOM.
 */
export const HtmlPage = Schema.Struct({
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  html: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_HTML)),
})
export type HtmlPage = typeof HtmlPage.Type

/** One question of a T3 user_input_request. An option's answer value is `value ?? label`. */
export const QuestionOption = Schema.Struct({
  label: Schema.String,
  description: Schema.String,
  value: Schema.NullOr(Schema.String),
})
export type QuestionOption = typeof QuestionOption.Type

export const Question = Schema.Struct({
  id: Schema.String,
  header: Schema.String,
  question: Schema.String,
  options: Schema.Array(QuestionOption),
  multiSelect: Schema.Boolean,
  /** False: only the options; true: free text too. */
  allowCustomAnswer: Schema.Boolean,
})
export type Question = typeof Question.Type

/** Question id -> answer: one string (an option value or free text), or option values for a multiSelect. */
export const Answers = Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Array(Schema.String)]))
export type Answers = typeof Answers.Type

/** One line of the agent's live to-do list (T3 todo_list). */
export const TodoItem = Schema.Struct({
  text: Schema.String,
  status: Schema.Literals(["pending", "running", "completed"]),
})
export type TodoItem = typeof TodoItem.Type

export const ApprovalState = Schema.Literals(["pending", "allowed", "denied", "expired"])
export type ApprovalState = typeof ApprovalState.Type

export const Approval = Schema.Struct({
  id: ApprovalId,
  botId: BotId,
  turnId: TurnId,
  conversationId: ConversationId,
  t3RequestId: T3RequestId,
  /** Tool name as T3 reports it, e.g. "Bash" or "Edit". */
  tool: Schema.String,
  /** One line: what the Bot wants to do. */
  summary: Schema.String,
  /** The command, path or diff, when there is one. */
  detail: Schema.NullOr(Schema.String),
  /** Set when the agent asked questions (tool "question"): answered with approvals.answer, not decide. */
  questions: Schema.NullOr(Schema.Array(Question)),
  /** The answers given, once answered. */
  answers: Schema.NullOr(Answers),
  state: ApprovalState,
  decidedBy: Schema.NullOr(MemberId),
  decidedAt: Schema.NullOr(Millis),
  createdAt: Millis,
})
export type Approval = typeof Approval.Type

export const ApprovalDecision = Schema.Literals(["allow-once", "always-allow", "deny"])
export type ApprovalDecision = typeof ApprovalDecision.Type

export const ApprovalRule = Schema.Struct({
  id: ApprovalRuleId,
  botId: BotId,
  tool: Schema.String,
  /** Command prefix or path glob; null matches every request for the tool. */
  pattern: Schema.NullOr(Schema.String),
  createdBy: PersonId,
  createdAt: Millis,
})
export type ApprovalRule = typeof ApprovalRule.Type

export const BotWithStatus = Schema.Struct({ bot: Bot, status: BotStatus })
export type BotWithStatus = typeof BotWithStatus.Type
