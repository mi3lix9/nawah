import {
  type BotId,
  type ConnectorId,
  type ConversationId,
  type GroupId,
  type MessageId,
  type Permission,
  type PermissionSet,
  type TeamRunId,
  type ToolGroup,
  type TurnId,
} from "@nawah/contracts"
import { Effect, Schedule, Schema } from "effect"
import { SqlClient } from "effect/sql"
import type { Fragment } from "effect/sql/Statement"
import { readableFor, subjectOf } from "../connections/received.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { GroupPermissions } from "../permissions/GroupPermissions.ts"
import { RATE_LIMIT } from "../messages/MessageService.ts"
import type { TurnLevel } from "../teams/limits.ts"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { callTeamTool, TEAM_TOOLS } from "./teamTools.ts"
import {
  BOT_TOOL_GROUPS,
  botTools,
  byTool,
  callBotTool,
  decodes,
  GROUP_ENDPOINTS,
  type BotEndpoint,
  type McpTool,
} from "./tools.ts"
import { cardOf } from "./cards.ts"
import { leaveOut } from "./leaveOut.ts"
import { readsInternal, type Origin } from "../bots/threads.ts"
import { agentTools, callAgentTool, isAgentTool, sawPrivate } from "./agentTools.ts"

const IN_FLIGHT = ["starting", "running", "awaiting-approval"]

/** The Bot a T3 thread belongs to, and the turn Nawah runs in it now (if any). */
export interface BotThread {
  readonly botId: BotId
  readonly handle: string
  readonly displayName: string
  readonly ownerId: string
  readonly conversationId: ConversationId
  /** The conversation's Group, null for a chat or bot-chat. */
  readonly groupId: string | null
  /** The turn is where the Bot keeps notes: a Bot Chat, or a Group it is in (not as a guest). */
  readonly keepsNotes: boolean
  readonly threadRootId: MessageId | null
  readonly triggerMessageId: MessageId
  /** Only a turn Nawah is running may act: a T3 thread used by hand afterwards may not. */
  readonly inFlight: boolean
  /**
   * The owner asked (or, for a team step, started the run): the Bot may reach every conversation it is in. Anyone else asked: only this
   * turn's conversation (and its Group), so a member can't make the Bot carry the owner's other chats over.
   */
  readonly ownerAsked: boolean
  /** Who asked: the author of the message that called the Bot, or a team run's starter (null if it is gone). */
  readonly askerId: string | null
  /** The tool groups the turn's level allows (its cap); null: every group (the owner's turn). */
  readonly toolGroups: ReadonlyArray<ToolGroup> | null
  /** The turn itself, what it runs at and the team run it is a step of: a `bots_ask` hands work on from it. */
  readonly turnId: TurnId
  readonly level: TurnLevel
  readonly teamRunId: TeamRunId | null
  /** Whose words the turn acts on. */
  readonly origin: Origin
  /** Set when an automation woke the Bot for this turn (owner level, unless its payload came from someone else). */
  readonly automationRunId?: string | null
  /** The outside person the turn answers (`Queued.contactId` in bots/Bot.ts); null: it answers members. */
  readonly contactId: string | null
  /** It answers one: every tool is held to its Thread and to what they may know, and no Group tool is offered. */
  readonly outside: boolean
  /** A turn nobody sees, a reading or a private follow-up (specs/bot-summaries/SPEC.md §2): it has no tools at all. */
  readonly summary?: boolean
}

/**
 * The Bot behind `t3ThreadId`, as seen by the connector with this token: only a turn that runs on that very computer
 * counts, so one computer can never act as a Bot for a turn that runs elsewhere. null when the thread is not a Nawah
 * Bot's (any other T3 thread on the machine), or its Bot's owner is out of the workspace.
 *
 * The current turn is the latest of that T3 thread. One that goes on in a T3 thread is recorded there before the
 * computer is told; one with a new thread, once its start result arrives. A Nawah thread may have several T3 threads
 * (bots/threads.ts), so another one's turn is never answered for.
 */
export const findBotThread = (connectorId: ConnectorId, t3ThreadId: string) =>
  botThread(connectorId, (sql) => sql`t.t3_thread_id = ${t3ThreadId}`)

/** The same for one turn, whose T3 thread may not be known yet. */
export const botThreadOfTurn = (connectorId: ConnectorId, turnId: TurnId) =>
  botThread(connectorId, (sql) => sql`t.id = ${turnId}`)

const botThread = Effect.fn("BotMcp.botThread")(function* (
  connectorId: ConnectorId,
  which: (sql: SqlClient.SqlClient) => Fragment,
) {
  const sql = yield* SqlClient.SqlClient
  const workspace = yield* Workspace
  const [row] = yield* sql<{
    botId: string
    handle: string
    displayName: string
    ownerId: string
    conversationId: string
    groupId: string | null
    threadRootId: string | null
    triggerMessageId: string
    triggerAuthorId: string | null
    state: string
    toolGroups: ReadonlyArray<ToolGroup> | null
    turnId: string
    level: TurnLevel
    teamRunId: string | null
    automationRunId: string | null
    origin: Origin
    keepsNotes: boolean
    contactId: string | null
    summary: boolean
  }>`
    SELECT t.bot_id, a.handle, a.display_name, b.owner_id, t.conversation_id, c.group_id, t.thread_root_id,
           t.trigger_message_id, COALESCE(t.asker_id, m.author_id) AS trigger_author_id, t.state,
           t.id AS turn_id, t.level, t.team_run_id, t.automation_run_id,
           t.origin, t.contact_id, t.summary_kind IS NOT NULL AS summary,
           NOT t.guest AND (c.kind = 'bot-chat' OR EXISTS (
             SELECT 1 FROM group_members gm WHERE gm.group_id = c.group_id AND gm.member_id = b.id)) AS keeps_notes,
           CASE WHEN t.level = 'owner' THEN NULL ELSE b.level_caps -> t.level -> 'tools' END AS tool_groups
    FROM bot_turns t
    JOIN bots b ON b.id = t.bot_id JOIN accounts a ON a.id = b.id
    JOIN conversations c ON c.id = t.conversation_id
    LEFT JOIN messages m ON m.id = t.trigger_message_id
    WHERE ${which(sql)} AND t.connector_id = ${connectorId}
      AND ${workspace.mayAct(sql`b.owner_id`, yield* now)}
    ORDER BY (t.state IN ('starting', 'running', 'awaiting-approval')) DESC, t.started_at DESC LIMIT 1`.pipe(
    Effect.orDie,
  )
  if (!row) return null
  return {
    botId: row.botId as BotId,
    handle: row.handle,
    displayName: row.displayName,
    ownerId: row.ownerId,
    conversationId: row.conversationId as ConversationId,
    groupId: row.groupId,
    keepsNotes: row.keepsNotes,
    threadRootId: row.threadRootId as MessageId | null,
    triggerMessageId: row.triggerMessageId as MessageId,
    inFlight: IN_FLIGHT.includes(row.state),
    // An automation runs at its owner's level when the owner set up all it says (a schedule, a check-in). A wake whose
    // payload someone else wrote is the owner's at level `user`, and so are its follow-ups and the steps it hands on.
    ownerAsked: row.level === "owner" && (row.automationRunId !== null || row.triggerAuthorId === row.ownerId),
    askerId: row.automationRunId !== null ? row.ownerId : row.triggerAuthorId,
    toolGroups: row.toolGroups,
    turnId: row.turnId as TurnId,
    level: row.level,
    teamRunId: row.teamRunId as TeamRunId | null,
    origin: row.origin,
    automationRunId: row.automationRunId,
    contactId: row.contactId,
    outside: row.contactId !== null,
    summary: row.summary,
  } satisfies BotThread
})

/** A turn of a Bot on this computer is starting and has no T3 thread yet: the asking agent may be it. */
const startingWithoutThread = (connectorId: ConnectorId) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql`
      SELECT 1 FROM bot_turns t
      WHERE t.connector_id = ${connectorId} AND t.state = 'starting' AND t.t3_thread_id IS NULL LIMIT 1`.pipe(
      Effect.map((rows) => rows.length > 0),
      Effect.orDie,
    ),
  )

/** The connector behind a live token (not revoked), or null. */
export const liveConnector = Effect.fn("BotMcp.liveConnector")(function* (token: string) {
  const connectors = yield* ConnectorService
  const auth = yield* connectors.authenticate(token).pipe(Effect.option)
  return auth._tag === "None" || auth.value.revoked ? null : auth.value.connectorId
})

/**
 * The Bot of `t3ThreadId` on this computer, or null. A brand-new Bot thread is known only once the
 * connector's StartTurn result arrives, which can be just after the agent starts its MCP servers:
 * while a turn on this computer is starting without a thread, an unknown thread is looked up again
 * for up to ~3 s. Other threads are answered at once.
 */
export const resolveThread = Effect.fn("BotMcp.resolveThread")(function* (
  connectorId: ConnectorId,
  t3ThreadId: string | null,
  waitForThread: boolean,
) {
  if (!t3ThreadId) return null
  const look = findBotThread(connectorId, t3ThreadId)
  const first = yield* look
  if (first !== null || !waitForThread || !(yield* startingWithoutThread(connectorId))) return first
  return yield* look.pipe(
    Effect.repeat({ schedule: Schedule.spaced("250 millis"), until: (t) => t !== null, times: 12 }),
  )
})

/** Both steps, for callers that have the token and thread at hand: null for a refused token. */
export const authenticate = (token: string, t3ThreadId: string | null, waitForThread: boolean) =>
  Effect.flatMap(liveConnector(token), (connectorId) =>
    connectorId === null
      ? Effect.succeed(null)
      : Effect.map(resolveThread(connectorId, t3ThreadId, waitForThread), (thread) => ({ thread })),
  )

// ---- which tools a turn has -------------------------------------------------

const outsideMessage = (thread: BotThread) =>
  `This turn was started by someone other than your owner, so you may act only in the conversation that called you${thread.groupId ? " and its Group" : ""}.`

const threadOnlyMessage = "This turn answers an outside person, so you may act only in their Thread."

/**
 * The tools a turn that answers an outside person keeps: the ones that act on one message or on the Thread itself.
 * Anything that reads or acts across the conversation, the Group or the Bot's other chats is left out.
 */
const THREAD_TOOLS = new Set<BotEndpoint>([
  "messages.send",
  "messages.edit",
  "messages.delete",
  "messages.react",
  "messages.pin",
  "polls.vote",
  "polls.close",
  "todos.mark",
  "threads.list",
  "threads.rename",
  "threads.setTags",
  "threads.close",
  "threads.reopen",
])

/** What the Bot holds in the turn's Group, read on every list and call: a promotion counts at once. null: not a member, or the Group is hidden. */
const groupFlagsOf = (thread: BotThread) =>
  Effect.gen(function* () {
    if (thread.groupId === null) return null
    const sql = yield* SqlClient.SqlClient
    const rows =
      yield* sql`SELECT 1 FROM group_members WHERE group_id = ${thread.groupId} AND member_id = ${thread.botId}`.pipe(
        Effect.orDie,
      )
    if (rows.length === 0) return null
    return yield* (yield* GroupPermissions)
      .forGroup(thread.groupId as GroupId, thread.botId)
      .pipe(Effect.orElseSucceed(() => null))
  })

/** The flag an admin tool needs: held by the Bot to be offered, and by the asker on a turn someone else started. */
const ADMIN_FLAG: Partial<Record<BotEndpoint, Permission>> = {
  "groups.update": "ManageGroup",
  "groups.createSection": "ManageRooms",
  "groups.updateSection": "ManageRooms",
  "groups.createRoom": "ManageRooms",
  "groups.updateRoom": "ManageRooms",
  "groups.removeMember": "RemoveMembers",
  "groups.ban": "BanMembers",
  "groups.unban": "BanMembers",
  "roles.assign": "ManageRoles",
  "roles.unassign": "ManageRoles",
}

/**
 * Why `tool` is not offered in this turn, or null when it is. Group tools only in a Group's
 * conversation, admin ones only if the Bot holds the flag the tool needs there; home_list only when the owner asked.
 * Unknown names pass: the call answers "Unknown tool" itself.
 */
const unavailable = (thread: BotThread, flags: PermissionSet | null, tool: string): string | null => {
  const tag = byTool.get(tool)
  if (tag && thread.toolGroups !== null && !thread.toolGroups.includes(BOT_TOOL_GROUPS[tag]))
    return `${tool} is not allowed for this turn.`
  if (tag && thread.outside && !THREAD_TOOLS.has(tag)) return threadOnlyMessage
  if (tag === "home.list" && !thread.ownerAsked) return outsideMessage(thread)
  const access = tag && GROUP_ENDPOINTS[tag]
  if (!access) return null
  if (thread.groupId === null) return "This turn is not in a Group, so Group tools are not available."
  if (flags === null) return "You are not a member of this turn's Group."
  if (access === "admin") {
    const need = tag ? ADMIN_FLAG[tag] : undefined
    if (need ? !flags.includes(need) : !flags.includes("Administrator"))
      return `Only admins can do this: you don't have the ${need ?? "Administrator"} permission in this Group.`
  }
  return null
}

/** Team tools: only in a Thread, and `bots_ask` only when the turn's level may send. */
const teamUnavailable = (thread: BotThread, tool: string): string | null => {
  if (tool === "bots_ask" && thread.toolGroups !== null && !thread.toolGroups.includes("send"))
    return `${tool} is not allowed for this turn.`
  if (tool === "bots_ask" && thread.threadRootId === null) return "You can ask other Bots only in a Thread."
  return null
}

// ---- scope of a turn someone other than the owner started ------------------

const ID_FIELDS = ["conversationId", "groupId", "messageId", "rootMessageId", "roomId", "sectionId"] as const

/**
 * Why this call is outside the turn, or null when it may run. A turn the owner started may reach
 * anything the Bot can; anyone else's turn only the conversation that called the Bot and its Group.
 * Bot messages other than plain text (replies, approval cards, pages) are never edited or deleted
 * through tools, and sends are rate-limited like a person's.
 */
const refuse = Effect.fn("BotMcp.refuse")(function* (thread: BotThread, tool: string, args: unknown) {
  const sql = yield* SqlClient.SqlClient
  const a = (typeof args === "object" && args !== null ? args : {}) as Record<string, unknown>
  const id = (k: string) => (typeof a[k] === "string" ? (a[k] as string) : null)

  if (tool === "messages_edit" || tool === "messages_delete") {
    const [m] = yield* sql<{ kind: string; streaming: boolean }>`
      SELECT kind, streaming FROM messages WHERE id = ${id("messageId")}`.pipe(Effect.orDie)
    if (m && (m.kind !== "text" || m.streaming)) return "Only plain text messages can be edited or deleted here."
  }
  if (tool === "messages_send") {
    const t = yield* now
    const [r] = yield* sql<{ n: number }>`
      SELECT count(*)::int AS n FROM messages
      WHERE author_id = ${thread.botId} AND kind = 'text' AND created_at > ${t - RATE_LIMIT.windowMs}`.pipe(
      Effect.orDie,
    )
    if ((r?.n ?? 0) >= RATE_LIMIT.messages) return "RateLimited: too many messages, wait a few seconds."
  }
  if (thread.outside) return yield* threadRefusal(thread, a)
  if (thread.ownerAsked) return null

  const outside = outsideMessage(thread)
  for (const field of ID_FIELDS) {
    const value = id(field)
    if (value === null) continue
    const [where] =
      field === "conversationId"
        ? [{ conversationId: value, groupId: null }]
        : field === "groupId"
          ? [{ conversationId: null, groupId: value }]
          : field === "roomId"
            ? yield* sql<{ conversationId: string | null; groupId: string | null }>`
                SELECT NULL AS conversation_id, group_id FROM rooms WHERE id = ${value}`.pipe(Effect.orDie)
            : field === "sectionId"
              ? yield* sql<{ conversationId: string | null; groupId: string | null }>`
                  SELECT NULL AS conversation_id, group_id FROM sections WHERE id = ${value}`.pipe(Effect.orDie)
              : yield* sql<{ conversationId: string | null; groupId: string | null }>`
                  SELECT conversation_id, NULL AS group_id FROM messages WHERE id = ${value}`.pipe(Effect.orDie)
    // Unknown ids fall through: the endpoint answers NotFound itself.
    if (!where) continue
    const inside =
      where.conversationId !== null
        ? where.conversationId === thread.conversationId
        : where.groupId !== null && where.groupId === thread.groupId
    if (!inside) return outside
  }
  return yield* askerRefusal(thread, tool, id("memberId"), id("roleId"))
})

/**
 * A turn that answers an outside person: every id the call names must be the turn's conversation, its Thread's root,
 * or a message in that Thread. A send must go in the Thread. Group, room and section ids are never inside.
 */
const threadRefusal = Effect.fn("BotMcp.threadRefusal")(function* (thread: BotThread, a: Record<string, unknown>) {
  const sql = yield* SqlClient.SqlClient
  const root = thread.threadRootId
  if (root === null) return threadOnlyMessage
  for (const field of ["groupId", "roomId", "sectionId", "toConversationId", "messageIds"])
    if (a[field] !== undefined && a[field] !== null) return threadOnlyMessage
  if ("conversationId" in a && a["conversationId"] !== thread.conversationId) return threadOnlyMessage
  // A send in the main flow (threadRootId null) or in another Thread is outside it.
  if ("threadRootId" in a && a["threadRootId"] !== root) return threadOnlyMessage
  if ("rootMessageId" in a && a["rootMessageId"] !== root) return threadOnlyMessage
  for (const field of ["messageId", "replyToId"]) {
    const value = a[field]
    if (value === undefined || value === null) continue
    if (typeof value !== "string") return threadOnlyMessage
    const [m] = yield* sql<{ inThread: boolean }>`
      SELECT (m.id = ${root} OR m.thread_root_id = ${root}) AND m.conversation_id = ${thread.conversationId}
        AND ${thread.contactId !== null ? sql`(m.author_id = ${thread.botId} OR ${readableFor(sql, thread.botId, thread.contactId)})` : sql`TRUE`} AS in_thread
      FROM messages m WHERE m.id = ${value}`.pipe(Effect.orDie)
    // Unknown ids are refused too: nothing outside the Thread is confirmed or denied.
    if (!m?.inThread) return threadOnlyMessage
  }
  return null
})

/** What a turn that answers an outside person may read of their Thread, and what they called it; null for members. */
const receivedIn = Effect.fnUntraced(function* (thread: BotThread) {
  if (thread.contactId === null) return null
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql<{ id: string }>`
    SELECT m.id FROM messages m WHERE (m.id = ${thread.threadRootId} OR m.thread_root_id = ${thread.threadRootId})
      AND ${readableFor(sql, thread.botId, thread.contactId)}`.pipe(Effect.orDie)
  return {
    ids: new Set<unknown>(rows.map((r) => r.id)),
    title: thread.threadRootId === null ? null : yield* subjectOf(sql, thread.threadRootId),
  }
})
type Received = Effect.Success<ReturnType<typeof receivedIn>>

/**
 * Drops from what a tool answers, at any depth and under any key, the messages an outside turn never reads: internal
 * notes, and, in an outside person's Thread, all but the `received` ones. Whatever names a message counts as one: a
 * whole one has a `visibility`, a quote or a preview an `id` of a message. The Thread's title is the one they gave it.
 */
export const forOutside = (value: unknown, received: Received): unknown => {
  if (typeof value !== "object" || value === null) return value
  const kept = (v: unknown) => {
    if (typeof v !== "object" || v === null) return true
    const { id, visibility } = v as { id?: unknown; visibility?: unknown }
    if (visibility === "internal") return false
    const isMessage = visibility !== undefined || (typeof id === "string" && id.startsWith("m_"))
    return !isMessage || received === null || received.ids.has(id)
  }
  if (Array.isArray(value)) return value.filter(kept).map((v) => forOutside(v, received))
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      received !== null && k === "threadTitle" ? received.title : kept(v) ? forOutside(v, received) : null,
    ]),
  )
}

/**
 * Someone other than the owner asked, and the tool changes who holds roles, who is in the Group or who is banned: the
 * Bot may, but so must the asker, against the same target (a Bot can't be a way around the asker's own rights).
 */
const askerRefusal = Effect.fn("BotMcp.askerRefusal")(function* (
  thread: BotThread,
  tool: string,
  memberId: string | null,
  roleId: string | null,
) {
  const tag = byTool.get(tool)
  const need =
    tag === "groups.removeMember" ||
    tag === "groups.ban" ||
    tag === "groups.unban" ||
    tag === "roles.assign" ||
    tag === "roles.unassign"
      ? ADMIN_FLAG[tag]
      : undefined
  if (!need || thread.groupId === null) return null
  const groupId = thread.groupId as GroupId
  const refusal = `The person who asked you can't do this: it needs ${need} and a place above the member and role it touches.`
  const permissions = yield* GroupPermissions
  const sql = yield* SqlClient.SqlClient
  const asker = thread.askerId
  if (asker === null) return refusal
  const flags = yield* permissions.forGroup(groupId, asker).pipe(Effect.orElseSucceed(() => [] as PermissionSet))
  if (!flags.includes(need) && !flags.includes("Administrator")) return refusal
  if (
    tag === "groups.removeMember" &&
    memberId?.startsWith("b_") &&
    !flags.includes("ManageBots") &&
    !flags.includes("Administrator")
  )
    return refusal
  if (memberId) {
    const above = yield* permissions.requireAbove(groupId, asker, memberId, refusal).pipe(Effect.option)
    if (above._tag === "None") return refusal
  }
  if (roleId && (tag === "roles.assign" || tag === "roles.unassign")) {
    const [role] = yield* sql<{ position: number }>`
      SELECT position FROM group_roles WHERE id = ${roleId} AND group_id = ${groupId}`.pipe(Effect.orDie)
    if (role && !(role.position < (yield* permissions.topPosition(groupId, asker)))) return refusal
  }
  return null
})

/**
 * This read stays where the turn answers: in the owner's own Bot Chat, which has nobody else, or on nothing but this
 * turn's conversation and its Group.
 */
export const readsHere = Effect.fn("BotMcp.readsHere")(function* (thread: BotThread, tool: string, args: unknown) {
  const tag = byTool.get(tool)
  if (tag && unavailable(thread, yield* groupFlagsOf(thread), tool) !== null) return false
  const sql = yield* SqlClient.SqlClient
  const [own] = yield* sql`
    SELECT 1 FROM conversations c JOIN participants p ON p.conversation_id = c.id AND p.member_id = ${thread.ownerId}
    WHERE c.id = ${thread.conversationId} AND c.kind = 'bot-chat'`.pipe(Effect.orDie)
  if (thread.ownerAsked && own) return true
  // Neither names a place: they read across all of them.
  if (!tag || tag === "home.list" || !decodes(tool, args)) return false
  return (yield* refuse({ ...thread, ownerAsked: false }, tool, args)) === null
})

// ---- MCP (JSON-RPC 2.0), the subset a tools-only server needs ---------------

const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"]

const CONTEXT_TOOL: McpTool = {
  name: "nawah_context",
  description:
    "Who you are in Nawah and where this turn is: your Bot id and handle, your owner, the conversation and thread you were called in, the message that called you, and whether you may act outside this conversation. Call it first.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
}

const instructionsFor = (thread: BotThread) =>
  [
    `You are @${thread.handle} ("${thread.displayName}"), a Bot in Nawah, a chat app. The nawah_* tools call Nawah as you.`,
    "Your final answer is posted as your reply in the conversation that called you; do not also post it with messages_send.",
    "Use messages_send only to write somewhere else, or a separate message on purpose.",
    "You see only the conversations and Groups you are a member of. Your tools fit this turn: Group tools only in a Group, admin tools only if you are an admin there.",
    "When someone other than your owner calls you, you may act only in that conversation and its Group.",
    "People choose whether you may read what they write: messages of those who haven't allowed it are left out of what you see.",
    "A page you show (html_render) loads nothing from other sites. Library files from cdn.jsdelivr.net/npm, unpkg.com or cdnjs.cloudflare.com work in <script src> and <link rel=stylesheet href> when the address has an exact version (chart.js@4.4.1/dist/chart.umd.js, not chart.js or @4): Nawah puts them into the page, at most 10 files and 3 MB. import statements, import maps, fetch, Google Fonts and other sites don't work: use system fonts and put your data in the page.",
    ...(thread.outside ? ["This turn answers an outside person: you may act only in their Thread."] : []),
  ].join(" ")

const NO_CARD_HINTS = { destructiveHint: false, openWorldHint: false }

const JsonRpcRequest = Schema.Struct({
  id: Schema.optional(Schema.NullOr(Schema.Union([Schema.String, Schema.Number]))),
  method: Schema.String,
  params: Schema.optional(
    Schema.Struct({
      protocolVersion: Schema.optional(Schema.Unknown),
      name: Schema.optional(Schema.Unknown),
      arguments: Schema.optional(Schema.Unknown),
    }),
  ),
})
type Id = string | number | null | undefined

const reply = (id: Id, result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result })
const error = (id: Id, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } })
const text = (value: unknown, isError = false) => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }],
  ...(isError ? { isError: true } : {}),
})

/**
 * Answers one JSON-RPC message from a Bot's agent. null for a notification (nothing to send back).
 * `thread` null: the caller is not a Nawah Bot thread, which sees no tools.
 */
export const handleMcp = Effect.fn("BotMcp.handle")(function* (thread: BotThread | null, message: unknown) {
  const decoded = Schema.decodeUnknownOption(JsonRpcRequest)(message)
  if (decoded._tag === "None") return error(null, -32600, "Expected one JSON-RPC request")
  const req = decoded.value
  if (req.id === undefined) return null
  switch (req.method) {
    case "initialize": {
      const asked = req.params?.protocolVersion
      return reply(req.id, {
        protocolVersion: typeof asked === "string" && PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "nawah", version: "0.1.0" },
        ...(thread && !thread.summary ? { instructions: instructionsFor(thread) } : {}),
      })
    }
    case "ping":
      return reply(req.id, {})
    case "tools/list": {
      if (!thread || thread.summary) return reply(req.id, { tools: [] })
      const flags = yield* groupFlagsOf(thread)
      const tools = [
        CONTEXT_TOOL,
        ...botTools().filter((t) => unavailable(thread, flags, t.name) === null),
        ...TEAM_TOOLS.filter((t) => teamUnavailable(thread, t.name) === null),
        ...(yield* agentTools(thread)),
      ]
      // Codex asks by what a server says of its tools: it doesn't for these. One that must ask says nothing.
      return reply(req.id, {
        tools: tools.map((t) => (cardOf(t.name) === "none" ? { ...t, annotations: NO_CARD_HINTS } : t)),
      })
    }
    case "tools/call": {
      const name = req.params?.name
      if (typeof name !== "string") return error(req.id, -32602, "Missing tool name")
      if (!thread) return reply(req.id, text("This T3 thread is not a Nawah Bot's, so it has no Nawah tools.", true))
      if (!thread.inFlight)
        return reply(req.id, text("Nawah tools work only while Nawah runs a turn of this Bot in this thread.", true))
      if (thread.summary) return reply(req.id, text("This turn has no tools.", true))
      if (name === CONTEXT_TOOL.name)
        return reply(
          req.id,
          text({
            you: { botId: thread.botId, handle: thread.handle, displayName: thread.displayName },
            ownerId: thread.ownerId,
            conversationId: thread.conversationId,
            groupId: thread.groupId,
            threadRootId: thread.threadRootId,
            triggerMessageId: thread.triggerMessageId,
            onlyThisConversation: !thread.ownerAsked,
            onlyThisThread: thread.outside === true,
          }),
        )
      if (TEAM_TOOLS.some((t) => t.name === name)) {
        const off = teamUnavailable(thread, name)
        if (off !== null) return reply(req.id, text(off, true))
        // Asking sends a message: the same rate as messages_send.
        const refused = name === "bots_ask" ? yield* refuse(thread, "messages_send", {}) : null
        if (refused !== null) return reply(req.id, text(refused, true))
        const outcome = yield* callTeamTool(thread, name, req.params?.arguments)
        return reply(req.id, outcome.ok ? text(outcome.value) : text(outcome.error, true))
      }
      if (isAgentTool(name)) {
        const outcome = yield* callAgentTool(thread, name, req.params?.arguments)
        return reply(req.id, outcome.ok ? text(outcome.value) : text(outcome.error, true))
      }
      const hidden = unavailable(thread, yield* groupFlagsOf(thread), name)
      if (hidden !== null) return reply(req.id, text(hidden, true))
      const refused = yield* refuse(thread, name, req.params?.arguments)
      if (refused !== null) return reply(req.id, text(refused, true))
      // What the owner alone may reach stays out of anyone else's turns in this T3 thread.
      if (thread.ownerAsked) {
        const below = { ...thread, ownerAsked: false }
        if (name === "home_list" || (yield* refuse(below, name, req.params?.arguments)) !== null)
          yield* sawPrivate(thread)
      }
      const outcome = yield* callBotTool(thread.botId, name, req.params?.arguments)
      if (!outcome.ok) return reply(req.id, text(outcome.error, true))
      const value =
        !thread.outside && readsInternal(thread.origin)
          ? outcome.value
          : // An internal note read as the root of a Thread would be refused above; the rest are filtered out here.
            forOutside(outcome.value, yield* receivedIn(thread))
      return reply(req.id, text(yield* leaveOut(thread.botId, value)))
    }
    default:
      return error(req.id, -32601, `Method not found: ${req.method}`)
  }
})
