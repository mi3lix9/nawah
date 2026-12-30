import { Effect, Schema } from "effect"
import { AutomationId, BotAgentFields, type Gates } from "./agents.ts"
import { BotAvatar } from "./botAvatar.ts"
import { BotConsentFields } from "./consent.ts"
import {
  ApprovalId,
  ApprovalRuleId,
  BotId,
  BotRequestId,
  ChannelId,
  ConnectorId,
  ConversationId,
  GroupId,
  MemberId,
  MessageId,
  Millis,
  PersonId,
  T3ProjectId,
  T3RequestId,
  T3ThreadId,
  TurnId,
} from "./ids.ts"
import { ApprovalAction } from "./nawahTools.ts"
import { DisplayName, Handle } from "./person.ts"
import { BotTemplateInfo } from "./templateRef.ts"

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
export const GuestAccess = Schema.Literals(["off", "contacts", "groups", "everyone"])
export type GuestAccess = typeof GuestAccess.Type

/** Who may use the Bot in a conversation it is a member of: "owner", "granted" (people with a grant), "members". */
export const UseAccess = Schema.Literals(["owner", "granted", "members"])
export type UseAccess = typeof UseAccess.Type

/** Who may open a Bot Chat with it: "owner", "granted" (people with a grant), "everyone". */
export const ChatAccess = Schema.Literals(["owner", "granted", "everyone"])
export type ChatAccess = typeof ChatAccess.Type

/**
 * Where a Bot can be used (specs/bot-model/SPEC.md §2), chosen when it is made. "me": only its owner, in their Bot Chat;
 * "group": only in one Group; "everywhere": Bot Chats, Groups, channels and guest mode, as its settings allow.
 */
export const BotKind = Schema.Literals(["me", "group", "everywhere"])
export type BotKind = typeof BotKind.Type

/** T3's runtime modes (permission levels), strictest first. */
export const RuntimeMode = Schema.Literals(["approval-required", "auto-accept-edits", "auto", "full-access"])
export type RuntimeMode = typeof RuntimeMode.Type

/** Strictest first: a turn runs at the lower of the Bot's mode and a cap's. */
export const RUNTIME_MODES = ["approval-required", "auto-accept-edits", "auto", "full-access"] as const

/** The stricter of two modes. */
export const stricterMode = (a: RuntimeMode, b: RuntimeMode): RuntimeMode =>
  RUNTIME_MODES.indexOf(a) <= RUNTIME_MODES.indexOf(b) ? a : b

const looserMode = (a: RuntimeMode, b: RuntimeMode): RuntimeMode => (stricterMode(a, b) === a ? b : a)

/** What Nawah tools a turn may use; each group is a slice of the Bot API (`BOT_TOOL_GROUPS` on the server). */
export const TOOL_GROUPS = ["read", "send", "threads", "content", "admin"] as const
export const ToolGroup = Schema.Literals(TOOL_GROUPS)
export type ToolGroup = typeof ToolGroup.Type

/** What a person at one level may do with the Bot. `runtimeMode` null: the Bot's own. */
export const Cap = Schema.Struct({
  runtimeMode: Schema.NullOr(RuntimeMode),
  tools: Schema.Array(ToolGroup),
  turnsPerHour: Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 10_000 })),
})
export type Cap = typeof Cap.Type

/** Caps for the two levels below the owner (owner turns are never capped). */
export const LevelCaps = Schema.Struct({ trusted: Cap, user: Cap })
export type LevelCaps = typeof LevelCaps.Type

export const DEFAULT_LEVEL_CAPS: LevelCaps = {
  trusted: { runtimeMode: null, tools: ["read", "send", "threads", "content"], turnsPerHour: 60 },
  user: { runtimeMode: "approval-required", tools: ["read", "send"], turnsPerHour: 10 },
}

/** @deprecated A Bot runs only on its owner's computer (specs/bot-model/SPEC.md §1). Always "owner". */
export const RunsOn = Schema.Literals(["owner", "user-then-owner", "user"])
export type RunsOn = typeof RunsOn.Type

/** A Bot's soul (who it is, its tone) and instructions (what it does and how), in Markdown. Longest allowed, in characters. */
export const MAX_SOUL = 20_000
export const MAX_INSTRUCTIONS = 50_000
export const Soul = Schema.String.check(Schema.isMaxLength(MAX_SOUL))
export const Instructions = Schema.String.check(Schema.isMaxLength(MAX_INSTRUCTIONS))
/** What the owner tells a Bot about one Group, longest allowed, in characters. */
export const MAX_PLACE_INSTRUCTIONS = 4_000
export const PlaceInstructions = Schema.String.check(Schema.isMaxLength(MAX_PLACE_INSTRUCTIONS))

/**
 * A starting point for a new Bot. It is copied when the Bot is made; a template that changes later changes no Bot.
 * @deprecated `templates.list` and `@nawah/templates/nawah` have Nawah's own as real templates.
 */
export interface BotTemplate {
  readonly id: "assistant" | "coder" | "reviewer" | "writer" | "blank"
  readonly name: string
  readonly soul: string
  readonly instructions: string
  readonly runtimeMode: RuntimeMode
  readonly chatMode: ChatMode
}

/** @deprecated See `BotTemplate`. Kept until New Bot opens the gallery. */
export const BOT_TEMPLATES: ReadonlyArray<BotTemplate> = [
  {
    id: "assistant",
    name: "Assistant",
    soul: "You are a calm, helpful assistant. You answer plainly, in the language you were asked in, and you say so when you don't know.",
    instructions:
      "Answer questions and help with everyday tasks. Keep replies short unless asked for detail. Ask one question when something is unclear instead of guessing.",
    runtimeMode: "approval-required",
    chatMode: "single",
  },
  {
    id: "coder",
    name: "Coder",
    soul: "You are a careful senior engineer. You prefer the smallest change that works, and you explain trade-offs in a sentence.",
    instructions:
      "Work in the project you are given: read before you edit, run the tests after a change, and report what you changed and what you didn't verify. Never commit or push unless asked.",
    runtimeMode: "auto-accept-edits",
    chatMode: "threads",
  },
  {
    id: "reviewer",
    name: "Reviewer",
    soul: "You are a precise, kind code reviewer. You point at the line, say why it matters, and suggest a fix.",
    instructions:
      "Review the change you are pointed at. Lead with what could break, then smaller notes. Don't rewrite code you weren't asked to change. End with one line: ship it, or what blocks it.",
    runtimeMode: "approval-required",
    chatMode: "threads",
  },
  {
    id: "writer",
    name: "Writer",
    soul: "You are a clear, warm writer. You cut filler, keep the author's voice, and never invent facts.",
    instructions:
      "Draft, edit and summarize text. When editing, return the improved text first and a short list of what you changed. Ask for the audience and length if they matter.",
    runtimeMode: "approval-required",
    chatMode: "single",
  },
  {
    id: "blank",
    name: "Blank",
    soul: "",
    instructions: "",
    runtimeMode: "approval-required",
    chatMode: "threads",
  },
]

/** A T3 model: the provider instance and the model slug, as T3's modelSelection names them. */
export const ModelSelection = Schema.Struct({ instanceId: Schema.String, model: Schema.String })
export type ModelSelection = typeof ModelSelection.Type

/** Where a skill is: the Bot's own folder, the project it works in, or the whole computer (it may hold private things). */
export const SkillPlace = Schema.Literals(["bot", "project", "computer"])
export type SkillPlace = typeof SkillPlace.Type

/** A skill the Bot's T3 project offers (T3 `ServerProviderSkill`), for the composer's `$` picker. */
export const BotSkill = Schema.Struct({
  /** What `$name` calls. */
  name: Schema.String,
  description: Schema.NullOr(Schema.String),
  /** Where it is on the computer; only the Bot's owner gets it. null: an older connector or server didn't say. */
  place: Schema.NullOr(SkillPlace).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type BotSkill = typeof BotSkill.Type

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
  /** Only its owner gets it; "" for everyone else, like the soul and the instructions. */
  t3ProjectName: Schema.String,
  /** It works in its own folder: `t3ProjectId` and `t3ProjectName` are then "", since older clients require them. */
  ownFolder: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  /** The name of the computer it runs on; only its owner gets it, null for everyone else. */
  computerName: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  replyIn: ReplyIn,
  chatMode: ChatMode,
  /** A server from before guest mode sends no key: "off", so one old Bot doesn't fail the whole bootstrap. */
  guestAccess: GuestAccess.pipe(Schema.withDecodingDefaultKey(Effect.succeed("off" as const))),
  /** Who may use it where it is a member. A server from before Bot access sends no key: "members", as it always was. */
  useAccess: UseAccess.pipe(Schema.withDecodingDefaultKey(Effect.succeed("members" as const))),
  /** Who may open a Bot Chat with it: "owner" by default. */
  chatAccess: ChatAccess.pipe(Schema.withDecodingDefaultKey(Effect.succeed("owner" as const))),
  /** Caps for `trusted` and `user`. */
  levelCaps: LevelCaps.pipe(Schema.withDecodingDefaultKey(Effect.succeed(DEFAULT_LEVEL_CAPS))),
  /** While on, only the owner's turns run. */
  paused: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  /** Its threads stay out of its owner's T3 lists (on by default). A server from before sends no key: on. */
  hideInT3: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
  /** Who it is: tone and character, Markdown. Empty for a Bot made before recipes. */
  soul: Soul.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
  /** What it does and how, Markdown. Empty for a Bot made before recipes. */
  instructions: Instructions.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
  /** Raised on every edit of the soul or the instructions; 0 for a Bot with no recipe yet. */
  recipeVersion: Schema.Number.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  /** @deprecated Always "owner"; kept until no screen reads it. */
  runsOn: RunsOn.pipe(Schema.withDecodingDefaultKey(Effect.succeed("owner" as const))),
  /** The permission mode asked for. `supportedMode` says what runs when the model's provider lacks it. */
  runtimeMode: RuntimeMode,
  /** null: the T3 project's default model. */
  model: Schema.NullOr(ModelSelection),
  /** When the photo last changed, null without one. Also the cache key for `accounts.photo`. */
  photoUpdatedAt: Schema.NullOr(Millis),
  /** Its drawn character, shown over the photo; null: its photo, or the Bot icon. */
  avatar: Schema.NullOr(BotAvatar).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  createdAt: Millis,
  /** Proactivity, teams and gates (specs/bot-platform/SPEC.md); all default for older servers. */
  ...BotAgentFields,
  /** `promise` and `spend` follow the permission mode (`effectiveGates`) until the owner sets either by hand. */
  gatesFollowMode: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  /** Where it can be used. A server from before kinds sends no key: "everywhere", as it always was. */
  kind: BotKind.pipe(Schema.withDecodingDefaultKey(Effect.succeed("everywhere" as const))),
  /** The one Group of a "group" Bot, null for the other kinds. */
  homeGroupId: Schema.NullOr(GroupId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** The template it was made from; only its owner gets it. null for the others, and for a Bot made without one. */
  template: Schema.NullOr(BotTemplateInfo).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** Who runs it, which AI company gets its text, and its own links (specs/bot-consent/SPEC.md). */
  ...BotConsentFields,
})
export type Bot = typeof Bot.Type

// ---- Modes that hold (specs/bot-model/SPEC.md §1) ---------------------------------------------------------

/** A Bot's settings in one Group it is in; null: "Same as Bot". */
export const BotGroupPlace = Schema.Struct({
  botId: BotId,
  groupId: GroupId,
  groupName: Schema.String,
  /** The mode when the owner asks. */
  mode: Schema.NullOr(RuntimeMode),
  /** The mode when others ask; replaces the `user` cap in this Group. */
  memberMode: Schema.NullOr(RuntimeMode),
  /** The most the Group's admins allow, whoever asks. */
  limitMode: Schema.NullOr(RuntimeMode),
  replyIn: Schema.NullOr(ReplyIn).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** Who may use it in this Group. */
  useAccess: Schema.NullOr(UseAccess).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** What the owner tells it about this Group; only its owner gets them, "" for everyone else. */
  instructions: PlaceInstructions.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
})
export type BotGroupPlace = typeof BotGroupPlace.Type

/** A Bot as the people who manage a Group's Bots see it. Nothing here tells what is on its owner's computer. */
export const GroupBot = Schema.Struct({
  botId: BotId,
  groupId: GroupId,
  handle: Handle,
  displayName: DisplayName,
  photoUpdatedAt: Schema.NullOr(Millis),
  /** Its drawn character, shown over the photo; null: its photo, or the Bot icon. */
  avatar: Schema.NullOr(BotAvatar).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** Whose Bot it is, and whose computer it runs on. */
  ownerId: PersonId,
  ownerName: Schema.String,
  kind: BotKind,
  /** The mode its turns run in here, by who asks, the limit counted in. */
  modes: Schema.Struct({ owner: RuntimeMode, trusted: RuntimeMode, user: RuntimeMode }),
  /** The most the Group's admins allow; null: no limit. */
  limitMode: Schema.NullOr(RuntimeMode),
})
export type GroupBot = typeof GroupBot.Type

/** What `bots.setKind` would take away, to show before it is confirmed. */
export const BotKindChanges = Schema.Struct({
  /** Groups and channels the Bot leaves. */
  groups: Schema.Array(Schema.Struct({ id: GroupId, name: Schema.String })),
  channels: Schema.Array(Schema.Struct({ id: ChannelId, name: Schema.String })),
  /** My own Bot Chat with it closes. Its messages come back if the Bot can have one again. */
  myBotChat: Schema.Boolean,
  /** How many other people's Bot Chats with it close. */
  otherBotChats: Schema.Number,
  /** Guest mode is on and turns off. */
  guestMode: Schema.Boolean,
  /** Automations that are on and pause, because they watch or post where the Bot no longer is. */
  automations: Schema.Array(Schema.Struct({ id: AutomationId, name: Schema.String })),
})
export type BotKindChanges = typeof BotKindChanges.Type

/** Why an approval was asked: the setting that decided the turn's mode, or what asked instead of the mode. */
export const ApprovalReason = Schema.Literals([
  "mode",
  "member-mode",
  "group-limit",
  /** The server owner's highest mode (`ServerRules.botMaxAccess`) lowered it. */
  "server-limit",
  "outside",
  "gate",
  "question",
  /** The provider asked although the mode is Full access. */
  "provider",
])
export type ApprovalReason = typeof ApprovalReason.Type

export interface TurnModeInput {
  readonly bot: Pick<Bot, "runtimeMode" | "levelCaps">
  readonly level: "owner" | "trusted" | "user"
  /** The Bot's settings in the turn's Group; null outside a Group, or when it has none there. */
  readonly place: Pick<BotGroupPlace, "mode" | "memberMode" | "limitMode"> | null
  /** An outside person's turn (with `outsideCode: always`), or a wake with someone else's payload: always asks. */
  readonly outside: boolean
  /** The asker isn't a member (`isOutsideMember`), whatever `outsideCode` says: the Bot's `user` cap, never `memberMode`. */
  readonly outsidePerson: boolean
  /** The server owner's highest mode (`ServerRules.botMaxAccess`). It comes last, whatever the Bot and the Group say. */
  readonly serverMax: RuntimeMode
}

/** The mode a turn runs in, and the setting that decided it. */
export const turnMode = ({
  bot,
  level,
  place,
  outside,
  outsidePerson,
  serverMax,
}: TurnModeInput): { readonly mode: RuntimeMode; readonly reason: ApprovalReason } => {
  if (outside) return { mode: "approval-required", reason: "outside" }
  const owner = place?.mode ?? bot.runtimeMode
  let mode = owner
  if (outsidePerson) mode = stricterMode(owner, bot.levelCaps.user.runtimeMode ?? bot.runtimeMode)
  else if (level !== "owner") {
    const cap = bot.levelCaps[level].runtimeMode ?? bot.runtimeMode
    const members = place?.memberMode ?? null
    const others = members === null ? cap : level === "trusted" ? looserMode(members, cap) : members
    mode = stricterMode(owner, others)
  }
  const limited = place?.limitMode ? stricterMode(mode, place.limitMode) : mode
  if (stricterMode(limited, serverMax) !== limited) return { mode: serverMax, reason: "server-limit" }
  return {
    mode: limited,
    reason:
      limited !== mode
        ? "group-limit"
        : mode === "full-access"
          ? "provider"
          : mode === owner
            ? "mode"
            : outsidePerson
              ? "outside"
              : "member-mode",
  }
}

/**
 * The most a stand-in for Auto may be; null: anything. Nobody but the owner gets Full access from it, and the Group's and
 * the server's limits hold for all.
 */
export const standInLimit = (
  asker: TurnModeInput["level"],
  ...limits: ReadonlyArray<RuntimeMode | null | undefined>
): RuntimeMode | null => {
  const limit = limits.reduce<RuntimeMode>(
    (strictest, next) => stricterMode(strictest, next ?? "full-access"),
    asker === "owner" ? "full-access" : "auto",
  )
  return limit === "full-access" ? null : limit
}

/** What runs when the model's provider lacks a mode; no list means it has every mode. Never above `limit`: it asks instead. */
export const supportedMode = (
  mode: RuntimeMode,
  providerModes: ReadonlyArray<RuntimeMode> | undefined,
  limit?: RuntimeMode | null,
): RuntimeMode => {
  if (!providerModes || providerModes.length === 0 || providerModes.includes(mode)) return mode
  if (mode === "auto" && providerModes.includes("full-access"))
    return limit && limit !== "full-access" ? "approval-required" : "full-access"
  if (mode === "full-access" && providerModes.includes("auto")) return "auto"
  return "approval-required"
}

/** The gates that hold on a turn in `mode`. */
export const effectiveGates = (
  bot: { readonly gates: Gates; readonly gatesFollowMode: boolean },
  mode: RuntimeMode,
): Gates => {
  if (!bot.gatesFollowMode) return bot.gates
  const level = mode === "full-access" ? "never" : mode === "auto" ? "unsure" : "always"
  return { ...bot.gates, promise: level, spend: level }
}

// ---- C · Bot access: grants, requests, activity ------------------------------------------------------

export const GrantSubjectKind = Schema.Literals(["person", "group"])
export type GrantSubjectKind = typeof GrantSubjectKind.Type

/** The levels a grant may give. */
export const GrantLevel = Schema.Literals(["trusted", "user", "blocked"])
export type GrantLevel = typeof GrantLevel.Type

export const BotGrant = Schema.Struct({
  botId: BotId,
  subjectKind: GrantSubjectKind,
  /** A PersonId or GroupId. */
  subjectId: Schema.String,
  /** The person's display name or the Group's name, for the list. */
  subjectName: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
  level: GrantLevel,
  by: PersonId,
  createdAt: Millis,
})
export type BotGrant = typeof BotGrant.Type

export const RequestState = Schema.Literals(["open", "allowed", "always", "declined", "expired"])
export type RequestState = typeof RequestState.Type

export const RequestAnswer = Schema.Literals(["once", "always", "decline"])
export type RequestAnswer = typeof RequestAnswer.Type

/** Someone without access mentioned the Bot; its owner answers (SPEC permissions §C "Requests"). */
export const BotRequest = Schema.Struct({
  id: BotRequestId,
  botId: BotId,
  personId: PersonId,
  /** The asker's display name, for the Inbox. */
  personName: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
  conversationId: ConversationId,
  triggerMessageId: MessageId,
  state: RequestState,
  createdAt: Millis,
  decidedAt: Schema.NullOr(Millis),
})
export type BotRequest = typeof BotRequest.Type

/** One turn someone other than the owner started, for the owner's Activity tab. */
export const BotActivityItem = Schema.Struct({
  turnId: TurnId,
  botId: BotId,
  personId: PersonId,
  personName: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
  /** The conversation's name when the owner is in it, else "a Chat" or the Group's name. */
  where: Schema.String,
  state: Schema.String,
  /** Always "owner" since Bots run only there; older clients require it. */
  ranOn: Schema.Literals(["owner", "asker"]),
  /** The T3 thread, only for a turn on the computer the Bot runs on now. */
  t3ThreadId: Schema.NullOr(T3ThreadId),
  startedAt: Millis,
  endedAt: Schema.NullOr(Millis),
})
export type BotActivityItem = typeof BotActivityItem.Type

/** @deprecated Bots run only on their owner's computer: no server sends one any more. */
export const BotRunner = Schema.Struct({
  botId: BotId,
  connectorId: ConnectorId,
  t3ProjectId: Schema.NullOr(T3ProjectId),
  t3ProjectName: Schema.NullOr(Schema.String),
  /** null: the Bot's model when that computer lists it, else its default. */
  model: Schema.NullOr(ModelSelection),
  runtimeMode: RuntimeMode,
  /** The computer is connected right now. */
  online: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  createdAt: Millis,
})
export type BotRunner = typeof BotRunner.Type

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
  /** Why it asked; null for an approval from before this was kept. */
  reason: Schema.NullOr(ApprovalReason).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** What `always-allow-similar` would allow from now on, e.g. "git status"; null: not offered. */
  similar: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** Set when it asks to use one of Nawah's own tools: what will happen and where. `summary` and `detail` stay for older apps. */
  action: Schema.NullOr(ApprovalAction).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** The Group of its conversation; null outside one, and from older servers. */
  groupId: Schema.NullOr(GroupId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type Approval = typeof Approval.Type

export const ApprovalDecision = Schema.Literals(["allow-once", "always-allow", "always-allow-similar", "deny"])
export type ApprovalDecision = typeof ApprovalDecision.Type

export const ApprovalRule = Schema.Struct({
  id: ApprovalRuleId,
  botId: BotId,
  tool: Schema.String,
  /** The whole request, or a command's first words with `match: "prefix"`; null matches every request for the tool. */
  pattern: Schema.NullOr(Schema.String),
  match: Schema.Literals(["exact", "prefix"]).pipe(Schema.withDecodingDefaultKey(Effect.succeed("exact" as const))),
  createdBy: PersonId,
  createdAt: Millis,
})
export type ApprovalRule = typeof ApprovalRule.Type

export const BotWithStatus = Schema.Struct({ bot: Bot, status: BotStatus })
export type BotWithStatus = typeof BotWithStatus.Type
