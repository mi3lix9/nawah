import { MAX_MEDIA_BYTES } from "@nawah/contracts"
import { constants } from "node:fs"
import { open, realpath, stat } from "node:fs/promises"
import { basename, extname, isAbsolute, relative, sep } from "node:path"
import { Schema } from "effect"
import type { T3McpServer } from "./t3/schema.ts"

/**
 * `nawah-connector mcp`: the MCP server T3 starts for each agent (stdio, one JSON-RPC message per
 * line). It forwards every message to Nawah's `POST /api/mcp`, naming the agent's T3 thread
 * (`T3CODE_THREAD_ID`, which T3 sets for each agent) so Nawah knows which Bot is asking. The tools
 * live on the Nawah server; this is only a pipe. An agent in any other T3 thread gets no tools.
 */

/**
 * The name of the entry in T3's `settings.mcpServers`: `nawah_` and 12 random hex digits, made once per link and kept in
 * the connector's config. An agent's tools are known by their server's name alone (`mcp__<name>__<tool>`), and some of
 * ours run without an approval, so nobody else may have the name: a repository's `.mcp.json` can't guess it.
 */
export const newMcpServerName = () => `nawah_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`

const CONFIG_ENV = "NAWAH_CONNECTOR_CONFIG"

/** The header Nawah reads the T3 thread from (apps/server/src/mcp/routes.ts). */
const THREAD_HEADER = "x-nawah-t3-thread"
const LATEST_PROTOCOL = "2025-06-18"

export interface BridgeOptions {
  /** null: this computer is not linked; the server answers with no tools. */
  readonly link: { readonly nawahUrl: string; readonly connectorToken: string } | null
  readonly t3ThreadId: string | null
  /** The agent's working folder (T3 starts this process there): `media_upload` reads nothing outside it. Default: the cwd. */
  readonly root?: string
  readonly fetch?: typeof fetch
}

interface Message {
  readonly id?: string | number | null
  readonly method?: unknown
  readonly params?: { readonly protocolVersion?: unknown; readonly name?: unknown; readonly arguments?: unknown }
}

/**
 * The one tool the bridge answers itself: it reads a file only this computer has and uploads it. The agent then sends the
 * returned Media with `messages_send` content `{ _tag: "media", items: [{ _tag: "upload", mediaId }] }`.
 */
const MEDIA_TOOL = {
  name: "media_upload",
  description:
    "Upload a file (up to 100 MB) from this thread's working folder to Nawah; a path outside it, or a link that leads out, is refused. Answers the Media JSON; send it with messages_send content " +
    '{"_tag":"media","items":[{"_tag":"upload","mediaId":"<id>"}]}.',
  inputSchema: {
    type: "object",
    properties: { path: { type: "string", description: "Absolute path of a regular file inside the working folder." } },
    required: ["path"],
    additionalProperties: false,
  },
}

// shortcut: a short list of common types; anything else goes up as octet-stream and the server sniffs images, upgrade with a real MIME table.
const TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".json": "application/json",
}

const toolResult = (id: Message["id"], text: string, isError = false) =>
  JSON.stringify({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }], ...(isError ? { isError } : {}) } })

/** `media_upload`: the file's bytes to `POST /api/media` with the bridge's own credentials; the answer is the Media JSON. */
const uploadFile = async (msg: Message, link: NonNullable<BridgeOptions["link"]>, options: BridgeOptions) => {
  const path = (msg.params?.arguments as { path?: unknown } | undefined)?.path
  if (typeof path !== "string" || path === "") return toolResult(msg.id, "path is required.", true)
  try {
    // Symlinks resolved on both sides, so neither `..` nor a link can lead out of the folder.
    const root = await realpath(options.root ?? process.cwd())
    const real = await realpath(path)
    const inside = relative(root, real)
    if (inside.split(sep)[0] === ".." || isAbsolute(inside))
      return toolResult(msg.id, `${path} is outside this thread's working folder (${root}).`, true)
    // One handle on the checked path, not following a link: swapping a symlink in after the check can't redirect it.
    const file = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW)
    let bytes: Buffer
    try {
      const info = await file.stat()
      if (!info.isFile()) return toolResult(msg.id, `${path} is not a regular file.`, true)
      // Node has no openat: re-check after opening. A folder swapped for a link since the check makes the path resolve
      // elsewhere, or name a different file than the one opened; either way it is refused.
      const again = await realpath(real)
      const named = await stat(again)
      if (again !== real || named.dev !== info.dev || named.ino !== info.ino)
        return toolResult(msg.id, `${path} changed while it was being read.`, true)
      if (info.size > MAX_MEDIA_BYTES) return toolResult(msg.id, `${path} is over 100 MB.`, true)
      bytes = await file.readFile()
    } finally {
      await file.close()
    }
    const res = await (options.fetch ?? fetch)(`${link.nawahUrl.replace(/\/+$/, "")}/api/media`, {
      method: "POST",
      headers: {
        "content-type": TYPES[extname(path).toLowerCase()] ?? "application/octet-stream",
        "x-nawah-media": JSON.stringify({ name: basename(path) }).replace(
          /[^\x20-\x7e]/g,
          (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
        ),
        authorization: `Bearer ${link.connectorToken}`,
        ...(options.t3ThreadId ? { [THREAD_HEADER]: options.t3ThreadId } : {}),
      },
      body: new Blob([new Uint8Array(bytes)]),
      signal: AbortSignal.timeout(300_000),
    })
    const text = await res.text()
    if (res.status === 401)
      return toolResult(msg.id, "Nawah refused this computer's link. Run `nawah-connector connect` again.", true)
    if (!res.ok) {
      let why = `Nawah answered HTTP ${res.status}.`
      try {
        const m = (JSON.parse(text) as { message?: unknown }).message
        if (typeof m === "string") why = m
      } catch {}
      return toolResult(msg.id, why, true)
    }
    return toolResult(msg.id, text)
  } catch (e) {
    return toolResult(msg.id, `Could not upload ${path}: ${e instanceof Error ? e.message : String(e)}`, true)
  }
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
  if (msg.method === "tools/call" && msg.params?.name === MEDIA_TOOL.name && msg.id !== undefined)
    return uploadFile(msg, link, options)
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
    const answer = (await res.json()) as { result?: { tools?: unknown } }
    // Only where Nawah lists Bot tools: an agent with none (not a Bot's thread) can't upload either.
    const tools = answer?.result?.tools
    if (msg.method === "tools/list" && Array.isArray(tools) && tools.length > 0) tools.push(MEDIA_TOOL)
    return JSON.stringify(answer)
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

/** An entry an earlier `start` with the same config wrote: under "nawah" before each link had its own name. */
const isOldEntry = Schema.is(
  Schema.Struct({
    transport: Schema.Struct({
      type: Schema.Literal("stdio"),
      args: Schema.Tuple([Schema.String.check(Schema.isPattern(/nawah|connector/)), Schema.Literal("mcp")]),
      env: Schema.optional(Schema.Array(Schema.Struct({ name: Schema.String, value: Schema.String }))),
    }),
  }),
)
export const oldMcpServers = (
  servers: Readonly<Record<string, unknown>>,
  name: string,
  configPath: string | undefined,
): ReadonlyArray<string> =>
  Object.entries(servers).flatMap(([other, entry]) =>
    other !== name &&
    /^nawah(_[0-9a-f]{12})?$/.test(other) &&
    isOldEntry(entry) &&
    entry.transport.env?.find((v) => v.name === CONFIG_ENV)?.value === configPath
      ? [other]
      : [],
  )

/**
 * The entry `start` writes into T3's settings: T3 runs `<node or bun> <script> mcp` for each agent. A custom
 * config path travels along, so the bridge reads the same link as the connector that wrote it.
 */
export const mcpServerEntry = (spec: { runtime: string; script: string; configPath?: string }): T3McpServer => ({
  enabled: true,
  transport: {
    type: "stdio",
    command: spec.runtime,
    args: [spec.script, "mcp"],
    env: spec.configPath === undefined ? [] : [{ name: CONFIG_ENV, value: spec.configPath }],
  },
})
