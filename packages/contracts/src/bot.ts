import { Schema } from "effect"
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

export const Bot = Schema.Struct({
  id: BotId,
  ownerId: PersonId,
  handle: Handle,
  displayName: DisplayName,
  connectorId: ConnectorId,
  t3ProjectId: T3ProjectId,
  t3ProjectName: Schema.String,
  replyIn: ReplyIn,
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
