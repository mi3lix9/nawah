import { Effect, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import {
  Answers,
  BotSkill,
  HtmlPage,
  ModelSelection,
  Question,
  RuntimeMode,
  T3Model,
  TodoItem,
  TurnStep,
} from "./bot.ts"
import { TemplateSkill, TemplateSkillFile } from "./botTemplate.ts"
import { BotId, CommandId, ConnectorId, Millis, PersonId, T3ProjectId, T3RequestId, T3ThreadId, TurnId } from "./ids.ts"

export const Connector = Schema.Struct({
  id: ConnectorId,
  ownerId: PersonId,
  /** The machine's hostname, editable later. */
  name: Schema.String,
  t3Version: Schema.String,
  online: Schema.Boolean,
  lastSeenAt: Schema.NullOr(Millis),
  /** What this connector can do beyond the basics, from its `hello`; "bot-recipes" means it can run a Bot's recipe. */
  capabilities: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([] as Array<string>))),
  createdAt: Millis,
})
export type Connector = typeof Connector.Type

/** A connector that can write a Bot's recipe into its own folder and put it in front of a thread's first message. */
export const CAPABILITY_BOT_RECIPES = "bot-recipes"
/** A connector that answers `ListSkills`; older ones would fail on a command they don't know, so they are never sent one. */
export const CAPABILITY_SKILLS = "skills"
/** A connector that never turns a turn's mode into one above `StartTurn.maxRuntimeMode`. */
export const CAPABILITY_MODE_CAP = "mode-cap"
/** A connector that writes `Recipe.skills` into a Bot's own folder and answers `ReadSkill`. */
export const CAPABILITY_BOT_SKILLS = "bot-skills"
/** A connector that answers `ResumeTurn`: a turn that waits for an Approval outlives a restart of either side. */
export const CAPABILITY_RESUME = "resume-turn"
/**
 * A connector that sends a `Step` for everything an agent does, subagents and tools it doesn't know included. Older ones
 * leave those out, so a turn that must not use tools (Bot summaries) never runs there.
 */
export const CAPABILITY_ALL_STEPS = "all-steps"
/** A connector that answers `DeleteThread`. */
export const CAPABILITY_DELETE_THREAD = "delete-thread"
/** A connector that tags the T3 threads of `StartTurn.hideInT3` turns and answers `HideThreads` (T3 0.1.18 and later). */
export const CAPABILITY_HIDE_THREADS = "hide-threads"
/** The T3 tag that hides a Bot's threads from T3's lists (T3's `hiddenThreadTags`). */
export const T3_HIDDEN_TAG = "bot"

/** What a computer gets with a turn so the agent there is this Bot (SPEC permissions §D "The recipe"). */
export const Recipe = Schema.Struct({
  version: Schema.Number,
  soul: Schema.String,
  instructions: Schema.String,
  /**
   * Whose folder it is: a new Bot may get the handle of one that is gone, and then starts without its files. Sent with
   * `skills`.
   */
  botId: Schema.optionalKey(BotId),
  /**
   * The template's skills, for the Bot's own folder: all it should have, so the connector removes the others it wrote.
   * Left out: leave them as they are. Needs `CAPABILITY_BOT_SKILLS`.
   */
  skills: Schema.optionalKey(Schema.Array(TemplateSkill)),
})
export type Recipe = typeof Recipe.Type

/** The connector's name on npm (packages/connector/scripts/npm.ts). */
export const CONNECTOR_PACKAGE = "nawah-connector"
/**
 * Whether `nawah-connector` is on npm. The one switch for the command a server gives out, and the app's steps around it:
 * turn it on after the first version is published (docs/13-publish-the-connector.md), never before.
 */
export const CONNECTOR_ON_NPM: boolean = false

/** The line somebody pastes to connect their computer. `-y`: npx must not stop to ask; `@latest`: nor run an old copy. */
export const connectCommand = (serverUrl: string, code: string, onNpm = CONNECTOR_ON_NPM) =>
  `${onNpm ? `npx -y ${CONNECTOR_PACKAGE}@latest` : "bun packages/connector/src/bin.ts"} connect ${serverUrl} ${code}`

/** Whether a server's command runs from npm: what the person needs first (Node, or Bun and this repo) follows from it. */
export const runsFromNpm = (command: string) => command.startsWith("npx ")

export const ConnectorLink = Schema.Struct({
  code: Schema.String,
  /** Ready to paste: `connectCommand`. */
  command: Schema.String,
  expiresAt: Millis,
})
export type ConnectorLink = typeof ConnectorLink.Type

export const T3Project = Schema.Struct({
  id: T3ProjectId,
  name: Schema.String,
  path: Schema.String,
})
export type T3Project = typeof T3Project.Type

/** T3's ProviderApprovalDecision values the connector sends. */
export const T3Decision = Schema.Literals(["accept", "acceptAlways", "decline"])
export type T3Decision = typeof T3Decision.Type

// ---- server -> connector -------------------------------------------------

export const ConnectorCommand = Schema.Union([
  Schema.TaggedStruct("ListProjects", { commandId: CommandId }),
  Schema.TaggedStruct("ListModels", { commandId: CommandId }),
  /** The user-invocable skills of a T3 project for the model's provider (null `projectId`: the Bot's own folder). */
  Schema.TaggedStruct("ListSkills", {
    commandId: CommandId,
    projectId: Schema.NullOr(T3ProjectId),
    botHandle: Schema.String,
    /** null: the project's default model. */
    model: Schema.NullOr(ModelSelection),
  }),
  /**
   * The files of one skill, for its owner to share. The connector answers only for a name `ListSkills` gives with the
   * same values, and follows no link out of the skill's folder. Needs `CAPABILITY_BOT_SKILLS`.
   */
  Schema.TaggedStruct("ReadSkill", {
    commandId: CommandId,
    projectId: Schema.NullOr(T3ProjectId),
    botHandle: Schema.String,
    model: Schema.NullOr(ModelSelection),
    name: Schema.String,
  }),
  Schema.TaggedStruct("StartTurn", {
    commandId: CommandId,
    turnId: TurnId,
    /** null: the Bot's own folder on this computer (`botHandle`), made and registered with T3 when it isn't yet. */
    projectId: Schema.NullOr(T3ProjectId),
    /** The Bot's handle, which names its own folder (`~/.nawah/bots/<handle>/`). Sent with a null `projectId`. */
    botHandle: Schema.optional(Schema.String),
    /** The Bot's soul and instructions. In its own folder they are files; in a picked project they lead the first message of a T3 thread. */
    recipe: Schema.optional(Schema.NullOr(Recipe)),
    /** null: create a T3 thread first and report its id in the result. */
    t3ThreadId: Schema.NullOr(T3ThreadId),
    /** A label for the new T3 thread; T3 Code replaces it with a generated title. */
    title: Schema.String,
    /** What T3 Code writes the generated title from: the trigger text, short. Sent with the first message only. */
    titleSeed: Schema.optional(Schema.String),
    text: Schema.String,
    /** The turn's mode. The connector runs `supportedMode` of it when the model's provider lacks it. */
    runtimeMode: RuntimeMode,
    /**
     * The strictest limit on this turn: the server owner's (`NAWAH_BOT_MAX_ACCESS`), a Group's, or a stand-in's. No mode
     * the connector picks goes above it. Left out: no limit. Needs `CAPABILITY_MODE_CAP`.
     */
    maxRuntimeMode: Schema.optionalKey(RuntimeMode),
    /** null: the project's default model (as before). */
    model: Schema.NullOr(ModelSelection),
    /**
     * Keeps the T3 thread out of T3's lists (`T3_HIDDEN_TAG`). A failed tag never fails the turn. Left out: as it is.
     * Needs `CAPABILITY_HIDE_THREADS`.
     */
    hideInT3: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.TaggedStruct("Respond", {
    commandId: CommandId,
    turnId: TurnId,
    t3ThreadId: T3ThreadId,
    requestId: T3RequestId,
    decision: T3Decision,
  }),
  /** Answers a T3 user_input_request (runtime-request.respond with answers). */
  Schema.TaggedStruct("Answer", {
    commandId: CommandId,
    turnId: TurnId,
    t3ThreadId: T3ThreadId,
    requestId: T3RequestId,
    answers: Answers,
  }),
  Schema.TaggedStruct("Stop", { commandId: CommandId, turnId: TurnId, t3ThreadId: T3ThreadId }),
  /**
   * After a reconnect: follow this turn again, which may have been started by an earlier connector process. Never starts
   * anything. Its result says which requests T3 still holds, and those are asked again. Needs `CAPABILITY_RESUME`.
   */
  Schema.TaggedStruct("ResumeTurn", {
    commandId: CommandId,
    turnId: TurnId,
    t3ThreadId: T3ThreadId,
    /** What the turn's `StartTurn` answered. */
    t3MessageId: Schema.String,
  }),
  /**
   * Deletes the T3 thread of a Bot summary for good. Only a thread in one of the summaries' own folders: the connector
   * refuses any other, whatever the server says. One that is gone already is fine. Needs `CAPABILITY_DELETE_THREAD`.
   */
  Schema.TaggedStruct("DeleteThread", { commandId: CommandId, t3ThreadId: T3ThreadId }),
  /**
   * Hides these T3 threads from T3's lists, or shows them again. Doing it twice changes nothing; one T3 deleted or never
   * had is fine. Needs `CAPABILITY_HIDE_THREADS`.
   */
  Schema.TaggedStruct("HideThreads", {
    commandId: CommandId,
    t3ThreadIds: Schema.Array(T3ThreadId),
    hidden: Schema.Boolean,
  }),
])
export type ConnectorCommand = typeof ConnectorCommand.Type

// ---- connector -> server -------------------------------------------------

export const CommandResult = Schema.Struct({
  commandId: CommandId,
  ok: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  /** ListProjects */
  projects: Schema.optionalKey(Schema.Array(T3Project)),
  /** StartTurn */
  t3ThreadId: Schema.optionalKey(T3ThreadId),
  /** StartTurn: T3's id of the message it sent, which `ResumeTurn` finds the turn by. Older connectors leave it out. */
  t3MessageId: Schema.optionalKey(Schema.String),
  /** ResumeTurn: the turn's requests that T3 still waits on. */
  openRequests: Schema.optionalKey(Schema.Array(T3RequestId)),
  /** ListModels */
  models: Schema.optionalKey(Schema.Array(T3Model)),
  /** ListSkills */
  skills: Schema.optionalKey(Schema.Array(BotSkill)),
  /** ReadSkill. `leftOut`: files a template can't have (links, hidden files, ones that aren't text). */
  skillFiles: Schema.optionalKey(
    Schema.Struct({ files: Schema.Array(TemplateSkillFile), leftOut: Schema.Array(Schema.String) }),
  ),
})
export type CommandResult = typeof CommandResult.Type

export const TurnEvent = Schema.Union([
  /** Full reply text so far. Full text, not a delta, so a lost event costs nothing. */
  Schema.TaggedStruct("Text", { turnId: TurnId, text: Schema.String }),
  Schema.TaggedStruct("Step", { turnId: TurnId, step: TurnStep }),
  /** The agent showed an HTML page (T3 `html_render`); sent once per page. */
  Schema.TaggedStruct("Html", { turnId: TurnId, page: HtmlPage }),
  Schema.TaggedStruct("ApprovalRequested", {
    turnId: TurnId,
    requestId: T3RequestId,
    tool: Schema.String,
    summary: Schema.String,
    detail: Schema.NullOr(Schema.String),
    /** The whole request: `summary` is its first line, cut short. Older connectors leave it out. */
    text: Schema.optionalKey(Schema.String),
    /** `text` is a command for a POSIX shell. Left out on Windows and unknown systems, whose quoting differs. */
    shell: Schema.optionalKey(Schema.Literal("posix")),
    /**
     * The request is a call of one of Nawah's own tools, through the MCP server this connector gave T3 (never one that
     * only has its name). Left out otherwise, and by older connectors.
     */
    nawahTool: Schema.optionalKey(Schema.Struct({ name: Schema.String, input: Schema.Unknown })),
  }),
  /** The agent asked questions (T3 user_input_request) and waits for the answers. */
  Schema.TaggedStruct("QuestionAsked", { turnId: TurnId, requestId: T3RequestId, questions: Schema.Array(Question) }),
  /** The agent's to-do list, whole, each time it changes. */
  Schema.TaggedStruct("Todos", { turnId: TurnId, items: Schema.Array(TodoItem) }),
  Schema.TaggedStruct("Completed", { turnId: TurnId, text: Schema.String }),
  Schema.TaggedStruct("Failed", { turnId: TurnId, reason: Schema.String }),
  Schema.TaggedStruct("Stopped", { turnId: TurnId }),
  /** T3 Code generated (or changed) the title of the turn's T3 thread. The server names the Nawah thread with it unless a member already renamed it. */
  Schema.TaggedStruct("ThreadTitled", { turnId: TurnId, title: Schema.String }),
])
export type TurnEvent = typeof TurnEvent.Type

export class ConnectorRevoked extends Schema.TaggedError<ConnectorRevoked>()("ConnectorRevoked", {}) {}

/**
 * Served on `GET /connector` (WebSocket). The socket is authenticated by the
 * connector token in `Authorization: Bearer`, so no payload carries it.
 */
export class ConnectorRpcs extends RpcGroup.make(
  Rpc.make("connector.hello", {
    payload: {
      machineName: Schema.String,
      t3Version: Schema.String,
      connectorVersion: Schema.String,
      /** Left out by connectors from before runners: []. */
      capabilities: Schema.optionalKey(Schema.Array(Schema.String)),
    },
    success: Schema.Struct({ connectorId: ConnectorId }),
    error: ConnectorRevoked,
  }),
  Rpc.make("connector.commands", {
    success: ConnectorCommand,
    error: ConnectorRevoked,
    stream: true,
  }),
  Rpc.make("connector.result", { payload: CommandResult, error: ConnectorRevoked }),
  Rpc.make("connector.turnEvent", { payload: { event: TurnEvent }, error: ConnectorRevoked }),
) {}

/** `POST /api/connectors/claim` body and response. */
/** A machine name: 1 to 100 characters, no control characters (Postgres text can't hold NUL). */
export const MachineName = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(100),
  Schema.isPattern(/^\P{Cc}+$/u),
)
export const ClaimRequest = Schema.Struct({ code: Schema.String, machineName: MachineName })
export const ClaimResponse = Schema.Struct({ connectorId: ConnectorId, token: Schema.String })
