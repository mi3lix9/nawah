import type { BotId, ConnectorId, ConversationId, MessageId } from "@nawah/contracts"
import { Effect, Schedule } from "effect"
import { SqlClient } from "effect/sql"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { botTools, callBotTool, type McpTool } from "./tools.ts"

/** The Bot a T3 thread belongs to, and where its latest turn is. */
export interface BotThread {
  readonly botId: BotId
  readonly handle: string
  readonly displayName: string
  readonly ownerId: string
  readonly conversationId: ConversationId
  readonly threadRootId: MessageId | null
  readonly triggerMessageId: MessageId
  /** Only a turn Nawah is running may act: a T3 thread used by hand afterwards may not. */
  readonly inFlight: boolean
}

/**
 * The Bot behind `t3ThreadId`, as seen by the connector with this token: only a Bot on that very
 * computer counts, so one owner's computer can never act as another's Bot. null when the thread is
 * not a Nawah Bot's (any other T3 thread on the machine).
 */
export const findBotThread = (connectorId: ConnectorId, t3ThreadId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const [row] = yield* sql<{
      botId: string
      handle: string
      displayName: string
      ownerId: string
      conversationId: string
      threadRootId: string | null
      triggerMessageId: string
      state: string
    }>`
      SELECT t.bot_id, a.handle, a.display_name, b.owner_id, t.conversation_id, t.thread_root_id,
             t.trigger_message_id, t.state
      FROM bot_turns t JOIN bots b ON b.id = t.bot_id JOIN accounts a ON a.id = b.id
      WHERE t.t3_thread_id = ${t3ThreadId} AND b.connector_id = ${connectorId}
      ORDER BY t.started_at DESC LIMIT 1`.pipe(Effect.orDie)
    if (!row) return null
    return {
      botId: row.botId as BotId,
      handle: row.handle,
      displayName: row.displayName,
      ownerId: row.ownerId,
      conversationId: row.conversationId as ConversationId,
      threadRootId: row.threadRootId as MessageId | null,
      triggerMessageId: row.triggerMessageId as MessageId,
      inFlight: ["starting", "running", "awaiting-approval"].includes(row.state),
    } satisfies BotThread
  })

/**
 * A live connector token (not revoked) and, when the thread is a Bot's, that Bot. A brand-new
 * Bot thread is listed by Nawah only once the connector's StartTurn result arrives, which can be
 * just after the agent starts its MCP servers: an unknown thread is looked up again for ~3 s.
 */
export const authenticate = (token: string, t3ThreadId: string | null, waitForThread: boolean) =>
  Effect.gen(function* () {
    const connectors = yield* ConnectorService
    const auth = yield* connectors.authenticate(token).pipe(Effect.option)
    if (auth._tag === "None" || auth.value.revoked) return null
    if (!t3ThreadId) return { thread: null }
    const look = findBotThread(auth.value.connectorId, t3ThreadId)
    const thread = waitForThread
      ? yield* look.pipe(
          Effect.repeat({ schedule: Schedule.spaced("250 millis"), until: (t) => t !== null, times: 12 }),
        )
      : yield* look
    return { thread }
  })

// ---- MCP (JSON-RPC 2.0), the subset a tools-only server needs ---------------

const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"]

const CONTEXT_TOOL: McpTool = {
  name: "nawah_context",
  description:
    "Who you are in Nawah and where this turn is: your Bot id and handle, your owner, the conversation and thread you were called in, and the message that called you. Call it first.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
}

const instructionsFor = (thread: BotThread) =>
  [
    `You are @${thread.handle} ("${thread.displayName}"), a Bot in Nawah, a chat app. The nawah_* tools call Nawah as you.`,
    "Your final answer is posted as your reply in the conversation that called you; do not also post it with messages_send.",
    "Use messages_send only to write somewhere else, or a separate message on purpose.",
    "You see only the conversations and Groups you are a member of; Group admin actions work only if you are an admin there.",
  ].join(" ")

interface JsonRpcRequest {
  readonly jsonrpc?: unknown
  readonly id?: string | number | null
  readonly method?: unknown
  readonly params?: Record<string, unknown>
}

const reply = (id: JsonRpcRequest["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result })
const error = (id: JsonRpcRequest["id"], code: number, message: string) => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message },
})
const text = (value: unknown, isError = false) => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }],
  ...(isError ? { isError: true } : {}),
})

/**
 * Answers one JSON-RPC message from a Bot's agent. null for a notification (nothing to send back).
 * `thread` null: the caller is not a Nawah Bot thread, which sees no tools.
 */
export const handleMcp = (thread: BotThread | null, message: unknown) =>
  Effect.gen(function* () {
    if (typeof message !== "object" || message === null || Array.isArray(message))
      return error(null, -32600, "Expected one JSON-RPC request")
    const req = message as JsonRpcRequest
    if (typeof req.method !== "string") return error(req.id, -32600, "Missing method")
    if (req.id === undefined) return null
    switch (req.method) {
      case "initialize": {
        const asked = req.params?.["protocolVersion"]
        return reply(req.id, {
          protocolVersion:
            typeof asked === "string" && PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "nawah", version: "0.1.0" },
          ...(thread ? { instructions: instructionsFor(thread) } : {}),
        })
      }
      case "ping":
        return reply(req.id, {})
      case "tools/list":
        return reply(req.id, { tools: thread ? [CONTEXT_TOOL, ...botTools()] : [] })
      case "tools/call": {
        const name = req.params?.["name"]
        if (typeof name !== "string") return error(req.id, -32602, "Missing tool name")
        if (!thread) return reply(req.id, text("This T3 thread is not a Nawah Bot's, so it has no Nawah tools.", true))
        if (!thread.inFlight)
          return reply(req.id, text("Nawah tools work only while Nawah runs a turn of this Bot in this thread.", true))
        if (name === CONTEXT_TOOL.name)
          return reply(
            req.id,
            text({
              you: { botId: thread.botId, handle: thread.handle, displayName: thread.displayName },
              ownerId: thread.ownerId,
              conversationId: thread.conversationId,
              threadRootId: thread.threadRootId,
              triggerMessageId: thread.triggerMessageId,
            }),
          )
        const outcome = yield* callBotTool(thread.botId, name, req.params?.["arguments"])
        return reply(req.id, outcome.ok ? text(outcome.value) : text(outcome.error, true))
      }
      default:
        return error(req.id, -32601, `Method not found: ${req.method}`)
    }
  })
