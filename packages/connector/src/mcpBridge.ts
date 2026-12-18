import type { T3McpServer } from "./t3/schema.ts"

/**
 * `nawah-connector mcp`: the MCP server T3 starts for each agent (stdio, one JSON-RPC message per
 * line). It forwards every message to Nawah's `POST /api/mcp`, naming the agent's T3 thread
 * (`T3CODE_THREAD_ID`, which T3 sets for each agent) so Nawah knows which Bot is asking. The tools
 * live on the Nawah server; this is only a pipe. An agent in any other T3 thread gets no tools.
 */

/** The name of the entry in T3's `settings.mcpServers`; its tools show up as `mcp__nawah__*`. */
export const MCP_SERVER_NAME = "nawah"

/** The header Nawah reads the T3 thread from (apps/server/src/mcp/routes.ts). */
const THREAD_HEADER = "x-nawah-t3-thread"
const LATEST_PROTOCOL = "2025-06-18"

export interface BridgeOptions {
  /** null: this computer is not linked; the server answers with no tools. */
  readonly link: { readonly nawahUrl: string; readonly connectorToken: string } | null
  readonly t3ThreadId: string | null
  readonly fetch?: typeof fetch
}

interface Message {
  readonly id?: string | number | null
  readonly method?: unknown
  readonly params?: { readonly protocolVersion?: unknown }
}

/**
 * What to answer when Nawah cannot: initialize and an empty tool list still work, so T3 never shows
 * the server as broken on a computer that is offline or not linked; anything else is an error.
 */
const local = (msg: Message, why: string): object | null => {
  if (msg.id === undefined) return null
  if (msg.method === "initialize")
    return {
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : LATEST_PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "nawah", version: "0.1.0" },
      },
    }
  if (msg.method === "tools/list") return { jsonrpc: "2.0", id: msg.id, result: { tools: [] } }
  if (msg.method === "ping") return { jsonrpc: "2.0", id: msg.id, result: {} }
  return { jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: why } }
}

/** One line in, at most one line out (null: a notification, nothing to answer). */
export const bridgeLine = async (line: string, options: BridgeOptions): Promise<string | null> => {
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch {
    return JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    return JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Expected one JSON-RPC request" },
    })
  const msg = parsed as Message
  const { link, t3ThreadId } = options
  if (link === null) return json(local(msg, "This computer is not linked to Nawah."))
  try {
    const res = await (options.fetch ?? fetch)(`${link.nawahUrl.replace(/\/+$/, "")}/api/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${link.connectorToken}`,
        ...(t3ThreadId ? { [THREAD_HEADER]: t3ThreadId } : {}),
      },
      body: line,
      signal: AbortSignal.timeout(60_000),
    })
    if (res.status === 202) return null
    if (res.status === 401)
      return json(local(msg, "Nawah refused this computer's link. Run `nawah-connector connect` again."))
    if (!res.ok) return json(local(msg, `Nawah answered HTTP ${res.status}.`))
    return JSON.stringify(await res.json())
  } catch (e) {
    return json(local(msg, `Nawah is unreachable: ${e instanceof Error ? e.message : String(e)}`))
  }
}

const json = (value: object | null) => (value === null ? null : JSON.stringify(value))

/**
 * Reads lines until stdin closes. Messages are answered concurrently (a slow tool call does not hold
 * up a ping); JSON-RPC matches answers by id.
 */
export const runBridge = async (
  input: AsyncIterable<Uint8Array | string>,
  write: (line: string) => void,
  options: BridgeOptions,
) => {
  const decoder = new TextDecoder()
  const pending = new Set<Promise<void>>()
  let buffer = ""
  const handle = (line: string) => {
    if (line.trim() === "") return
    const p = bridgeLine(line, options).then((out) => void (out !== null && write(`${out}\n`)))
    pending.add(p)
    void p.finally(() => pending.delete(p))
  }
  for await (const chunk of input) {
    buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true })
    let nl: number
    while ((nl = buffer.indexOf("\n")) >= 0) {
      handle(buffer.slice(0, nl))
      buffer = buffer.slice(nl + 1)
    }
  }
  handle(buffer)
  await Promise.all(pending)
}

/**
 * The entry `start` writes into T3's settings: T3 runs `<bun> <bin.ts> mcp` for each agent. A custom
 * config path travels along, so the bridge reads the same link as the connector that wrote it.
 */
export const mcpServerEntry = (spec: { bun: string; script: string; configPath?: string }): T3McpServer => ({
  enabled: true,
  transport: {
    type: "stdio",
    command: spec.bun,
    args: [spec.script, "mcp"],
    env: spec.configPath === undefined ? [] : [{ name: "NAWAH_CONNECTOR_CONFIG", value: spec.configPath }],
  },
})
