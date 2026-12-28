/**
 * The slice of T3 Code's orchestration protocol the connector calls, vendored from T3 v0.1.16
 * (`@t3tools/contracts` is private and not on npm). Decoding is lenient on purpose: structs ignore
 * unknown fields, and unknown stream item kinds fall through to `{ kind: string }`.
 *
 * Sources, all in `packages/contracts/src/` at tag v0.1.16:
 * - `project.ts`: `ProjectCreatePayload` (`workspaceRoot`, `createWorkspaceRootIfMissing`)
 * - `orchestrationV2.ts`: `ORCHESTRATION_V2_WS_METHODS`, `OrchestrationV2Command` (thread.create,
 *   message.dispatch, runtime-request.respond, thread.metadata.update, thread.stop, thread.archive, thread.delete,
 *   thread.tag.set from v0.1.18),
 *   `OrchestrationV2DispatchCommandResult`, `OrchestrationV2ShellStreamItem`,
 *   `OrchestrationV2ThreadStreamItem`, `OrchestrationV2Run`, `OrchestrationV2TurnItem`,
 *   `OrchestrationV2ConversationMessage`
 * - `providerPolicy.ts`: `ProviderApprovalDecision`, `RuntimeMode`
 * - `auth.ts`: `AuthWebSocketTicketResult`
 * - `environment.ts`: `ORCHESTRATION_PROTOCOL_VERSION` (2), `ORCHESTRATION_PROTOCOL_QUERY_PARAM`
 *
 * Wire: Effect RPC with `RpcSerialization.layerJson` over `ws://<host>/ws?orchestrationProtocol=2&wsTicket=<ticket>`.
 */
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

export const T3_PROTOCOL_VERSION = 2

export const T3_METHODS = {
  dispatchCommand: "orchestration.dispatchCommand",
  mutateProject: "projects.mutate",
  subscribeShell: "orchestration.subscribeShell",
  subscribeThread: "orchestration.subscribeThread",
  /** `server.getConfig`: the server config; `providers` lists provider instances and their models. */
  getConfig: "server.getConfig",
  /**
   * `server.refreshProviders` (T3 after v0.1.16): with `instanceId` and `cwd`, rescans that folder and answers the
   * provider with its `workspaceSnapshots`, whose skills include the project's own.
   */
  refreshProviders: "server.refreshProviders",
  /** `server.updateSettings`: a settings patch; `mcpServers` entries merge by name (T3 asks the `providers:manage` scope). */
  updateSettings: "server.updateSettings",
  /** `server.getSettings`: only the names and commands of `mcpServers` are read. */
  getSettings: "server.getSettings",
} as const

/** `ProviderApprovalDecision` also has `acceptForSession` and `cancel`; the connector sends these three. */
export const T3ApprovalDecision = Schema.Literals(["accept", "acceptAlways", "decline"])

export const T3RuntimeMode = Schema.Literals(["approval-required", "auto-accept-edits", "auto", "full-access"])

export const T3ModelSelection = Schema.Struct({
  instanceId: Schema.String,
  model: Schema.String,
  options: Schema.optional(Schema.Unknown),
})
export type T3ModelSelection = typeof T3ModelSelection.Type

/**
 * `ProjectCreatePayload`: registers a folder as a project; `createWorkspaceRootIfMissing` makes T3 create the folder.
 * It goes through `projects.mutate`: `orchestration.dispatchCommand` takes only thread commands.
 */
export const T3ProjectCreate = Schema.Struct({
  type: Schema.Literal("project.create"),
  commandId: Schema.String,
  projectId: Schema.String,
  title: Schema.String,
  workspaceRoot: Schema.String,
  createWorkspaceRootIfMissing: Schema.Boolean,
})

// ---- commands (encoded form, as sent on the wire) ------------------------------------------

export const T3Command = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("thread.create"),
    commandId: Schema.String,
    createdBy: Schema.Literal("agent"),
    creationSource: Schema.Literal("server"),
    threadId: Schema.String,
    projectId: Schema.String,
    title: Schema.String,
    modelSelection: T3ModelSelection,
    runtimeMode: T3RuntimeMode,
    interactionMode: Schema.Literals(["default", "plan"]),
    branch: Schema.Null,
    worktreePath: Schema.Null,
  }),
  Schema.Struct({
    type: Schema.Literal("message.dispatch"),
    commandId: Schema.String,
    createdBy: Schema.Literal("agent"),
    creationSource: Schema.Literal("server"),
    threadId: Schema.String,
    messageId: Schema.String,
    text: Schema.String,
    /** The first message of a new thread: T3 names the thread from it when its title is a placeholder. */
    titleSeed: Schema.optional(Schema.String),
    attachments: Schema.Array(Schema.Never),
    dispatchMode: Schema.Struct({ type: Schema.Literal("start_immediately") }),
  }),
  Schema.Struct({
    type: Schema.Literal("runtime-request.respond"),
    commandId: Schema.String,
    threadId: Schema.String,
    requestId: Schema.String,
    /** An approval carries `decision`, a user_input_request carries `answers`. */
    decision: Schema.optional(T3ApprovalDecision),
    answers: Schema.optional(Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Array(Schema.String)]))),
  }),
  Schema.Struct({
    type: Schema.Literal("thread.runtime-mode.set"),
    commandId: Schema.String,
    threadId: Schema.String,
    runtimeMode: T3RuntimeMode,
  }),
  Schema.Struct({
    type: Schema.Literal("thread.model-selection.set"),
    commandId: Schema.String,
    threadId: Schema.String,
    modelSelection: T3ModelSelection,
  }),
  /** With `regenerateTitle`, T3 writes a title from the thread's first message; `title` shows until it does. */
  Schema.Struct({
    type: Schema.Literal("thread.metadata.update"),
    commandId: Schema.String,
    threadId: Schema.String,
    title: Schema.String,
    regenerateTitle: Schema.Literal(true),
  }),
  Schema.Struct({ type: Schema.Literal("thread.stop"), commandId: Schema.String, threadId: Schema.String }),
  Schema.Struct({ type: Schema.Literal("thread.archive"), commandId: Schema.String, threadId: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("thread.delete"),
    commandId: Schema.String,
    threadId: Schema.String,
  }),
  /** T3 0.1.18: one line, at most 64 characters. A thread with a tag in `hiddenThreadTags` leaves T3's lists. */
  Schema.Struct({
    type: Schema.Literal("thread.tag.set"),
    commandId: Schema.String,
    threadId: Schema.String,
    tag: Schema.String,
    tagged: Schema.Boolean,
  }),
])
export type T3Command = typeof T3Command.Type

export const T3DispatchResult = Schema.Struct({ sequence: Schema.Number })

// ---- shell stream: projects ---------------------------------------------------------------

export const T3ProjectShell = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  workspaceRoot: Schema.String,
  defaultModelSelection: Schema.optional(Schema.NullOr(T3ModelSelection)),
  archivedAt: Schema.optional(Schema.NullOr(Schema.String)),
})
export type T3ProjectShell = typeof T3ProjectShell.Type

export const T3ThreadShell = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  modelSelection: Schema.optional(T3ModelSelection),
  runtimeMode: Schema.optional(Schema.String),
  updatedAt: Schema.optional(Schema.String),
})
export type T3ThreadShell = typeof T3ThreadShell.Type

/** The server splits one snapshot over several items, then sends `{ kind: "synchronized" }`. */
export const T3ShellItem = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("snapshot"),
    snapshot: Schema.Struct({
      projects: Schema.Array(T3ProjectShell),
      threads: Schema.Array(T3ThreadShell),
    }),
  }),
  Schema.Struct({ kind: Schema.String }),
])
export type T3ShellItem = typeof T3ShellItem.Type

// ---- thread stream -------------------------------------------------------------------------

export const T3Message = Schema.Struct({
  id: Schema.String,
  runId: Schema.optional(Schema.NullOr(Schema.String)),
  role: Schema.String,
  text: Schema.String,
})
export type T3Message = typeof T3Message.Type

export const T3Run = Schema.Struct({
  id: Schema.String,
  userMessageId: Schema.String,
  status: Schema.String,
})
export type T3Run = typeof T3Run.Type

/** One row for every `OrchestrationV2TurnItem` type; only the fields the mapper reads. */
export const T3TurnItem = Schema.Struct({
  id: Schema.String,
  runId: Schema.optional(Schema.NullOr(Schema.String)),
  type: Schema.String,
  status: Schema.String,
  title: Schema.optional(Schema.NullOr(Schema.String)),
  /** The provider's own id: a tool call and the approval it waits for have the same one. */
  nativeItemRef: Schema.optional(
    Schema.NullOr(Schema.Struct({ nativeId: Schema.optional(Schema.NullOr(Schema.String)), strength: Schema.String })),
  ),
  // command_execution
  input: Schema.optional(Schema.Unknown),
  output: Schema.optional(Schema.Unknown),
  exitCode: Schema.optional(Schema.Number),
  // file_change
  fileName: Schema.optional(Schema.String),
  // dynamic_tool
  toolName: Schema.optional(Schema.NullOr(Schema.String)),
  // file_search, web_search
  pattern: Schema.optional(Schema.String),
  patterns: Schema.optional(Schema.Array(Schema.String)),
  // approval_request
  requestId: Schema.optional(Schema.String),
  requestKind: Schema.optional(Schema.String),
  prompt: Schema.optional(Schema.String),
  reason: Schema.optional(Schema.String),
  // user_input_request: decoded by the mapper, so one bad question does not drop the item
  questions: Schema.optional(Schema.Unknown),
  // todo_list: likewise
  steps: Schema.optional(Schema.Unknown),
  // error
  failure: Schema.optional(Schema.Struct({ message: Schema.String })),
})
export type T3TurnItem = typeof T3TurnItem.Type

/** What every turn item has, for one whose other fields aren't what `T3TurnItem` expects. */
export const T3AnyItem = Schema.Struct({
  id: Schema.String,
  runId: Schema.optional(Schema.NullOr(Schema.String)),
  type: Schema.String,
})
export type T3AnyItem = typeof T3AnyItem.Type

/** One entry of `user_input_request.questions`. */
export const T3Question = Schema.Struct({
  id: Schema.String,
  header: Schema.optional(Schema.String),
  question: Schema.String,
  options: Schema.Array(
    Schema.Struct({
      label: Schema.String,
      description: Schema.optional(Schema.String),
      value: Schema.optional(Schema.String),
    }),
  ),
  multiSelect: Schema.optional(Schema.Boolean),
  allowCustomAnswer: Schema.optional(Schema.Boolean),
})

/** One entry of `todo_list.steps`. */
export const T3TodoStep = Schema.Struct({
  text: Schema.String,
  status: Schema.Literals(["pending", "running", "completed"]),
})

export const T3Projection = Schema.Struct({
  thread: Schema.optional(Schema.Struct({ title: Schema.String })),
  runs: Schema.optional(Schema.Array(T3Run)),
  messages: Schema.optional(Schema.Array(T3Message)),
  /** Each decoded by the mapper, so one it can't read doesn't drop the snapshot. */
  turnItems: Schema.optional(Schema.Array(Schema.Unknown)),
})
export type T3Projection = typeof T3Projection.Type

export const T3ThreadItem = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("snapshot"), projection: T3Projection }),
  Schema.Struct({
    kind: Schema.Literal("event"),
    sequence: Schema.Number,
    event: Schema.Struct({ type: Schema.String, payload: Schema.Unknown }),
  }),
  Schema.Struct({ kind: Schema.String }),
])
export type T3ThreadItem = typeof T3ThreadItem.Type

/**
 * `ServerProviderSkill` (T3 `packages/contracts/src/server.ts`): what a composer's `$` picker lists. `userInvocable`
 * false is a skill only agents may call; composers hide it.
 */
export const T3Skill = Schema.Struct({
  name: Schema.String,
  description: Schema.optional(Schema.String),
  shortDescription: Schema.optional(Schema.String),
  /** Its SKILL.md. */
  path: Schema.optional(Schema.String),
  enabled: Schema.optional(Schema.Boolean),
  userInvocable: Schema.optional(Schema.Boolean),
})
export type T3Skill = typeof T3Skill.Type

/** A provider's skills; the machine's in `skills`, a folder's (machine plus project) in its workspace snapshot. */
const T3ProviderSkills = {
  instanceId: Schema.String,
  skills: Schema.optional(Schema.Array(T3Skill)),
  workspaceSnapshots: Schema.optional(
    Schema.Array(Schema.Struct({ cwd: Schema.String, skills: Schema.Array(T3Skill) })),
  ),
}

/** The part of `server.getConfig` the connector reads: provider instances, their models and skills. */
export const T3Config = Schema.Struct({
  providers: Schema.Array(
    Schema.Struct({
      ...T3ProviderSkills,
      driver: Schema.String,
      displayName: Schema.optional(Schema.String),
      enabled: Schema.Boolean,
      supportedRuntimeModes: Schema.optional(Schema.Array(T3RuntimeMode)),
      models: Schema.Array(Schema.Struct({ slug: Schema.String, name: Schema.String })),
    }),
  ),
})

/** `ServerProviderUpdatedPayload`, the answer of `server.refreshProviders`: only the skills are read. */
export const T3ProvidersSkills = Schema.Struct({ providers: Schema.Array(Schema.Struct(T3ProviderSkills)) })
export type T3Config = typeof T3Config.Type

/** An MCP server T3 gives every agent on the machine (`settings.mcpServers.<name>`), as T3 0.1.16 stores it. */
export const T3McpServer = Schema.Struct({
  enabled: Schema.Boolean,
  transport: Schema.Struct({
    type: Schema.Literal("stdio"),
    command: Schema.String,
    args: Schema.Array(Schema.String),
    env: Schema.Array(Schema.Struct({ name: Schema.String, value: Schema.String })),
  }),
})
export type T3McpServer = typeof T3McpServer.Type

/** The part of `server.getSettings` the connector reads. */
export const T3McpSettings = Schema.Struct({
  mcpServers: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  /** T3 0.1.18: hides threads with one of `hiddenThreadTags` from its lists, archived ones too. */
  hideTaggedThreads: Schema.optional(Schema.Boolean),
  hiddenThreadTags: Schema.optional(Schema.Array(Schema.String)),
})

/** Errors on the T3 socket are tagged structs; the connector only reads `message`. */
export const T3RpcError = Schema.Unknown

export const T3Rpcs = RpcGroup.make(
  Rpc.make(T3_METHODS.dispatchCommand, { payload: T3Command, success: T3DispatchResult, error: T3RpcError }),
  Rpc.make(T3_METHODS.mutateProject, { payload: T3ProjectCreate, success: Schema.Unknown, error: T3RpcError }),
  Rpc.make(T3_METHODS.getConfig, { payload: Schema.Struct({}), success: T3Config, error: T3RpcError }),
  Rpc.make(T3_METHODS.refreshProviders, {
    payload: Schema.Struct({
      instanceId: Schema.String,
      cwd: Schema.String,
      /** Answer only this instance's snapshot of `cwd`. */
      workspaceSnapshotsOnDemand: Schema.Boolean,
    }),
    success: T3ProvidersSkills,
    error: T3RpcError,
  }),
  Rpc.make(T3_METHODS.updateSettings, {
    payload: Schema.Struct({
      /** null removes the server. */
      patch: Schema.Struct({
        mcpServers: Schema.optionalKey(Schema.Record(Schema.String, Schema.NullOr(T3McpServer))),
        hideTaggedThreads: Schema.optionalKey(Schema.Boolean),
        /** Replaces the whole list. */
        hiddenThreadTags: Schema.optionalKey(Schema.Array(Schema.String)),
      }),
      sparseResult: Schema.Boolean,
    }),
    success: Schema.Unknown,
    error: T3RpcError,
  }),
  Rpc.make(T3_METHODS.getSettings, { payload: Schema.Struct({}), success: T3McpSettings, error: T3RpcError }),
  Rpc.make(T3_METHODS.subscribeShell, {
    payload: Schema.Struct({
      afterSequence: Schema.optionalKey(Schema.Number),
      /** Makes the server end the initial snapshot with `{ kind: "synchronized" }`. */
      requestCompletionMarker: Schema.optionalKey(Schema.Boolean),
    }),
    success: T3ShellItem,
    error: T3RpcError,
    stream: true,
  }),
  Rpc.make(T3_METHODS.subscribeThread, {
    payload: Schema.Struct({
      threadId: Schema.String,
      afterSequence: Schema.optionalKey(Schema.Number),
      requestCompletionMarker: Schema.optionalKey(Schema.Boolean),
    }),
    success: T3ThreadItem,
    error: T3RpcError,
    stream: true,
  }),
)

/** `POST /api/auth/websocket-ticket/rpc` */
export const T3TicketResult = Schema.Struct({ ticket: Schema.String })

/** `GET /.well-known/t3/environment` */
export const T3Environment = Schema.Struct({
  serverVersion: Schema.String,
  orchestrationProtocolVersion: Schema.optional(Schema.Number),
  label: Schema.optional(Schema.String),
})
export type T3Environment = typeof T3Environment.Type
