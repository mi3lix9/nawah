import { Effect } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { authenticate, handleMcp } from "./mcp.ts"

/** The header the connector's MCP bridge names its T3 thread in (from `T3CODE_THREAD_ID`). */
export const T3_THREAD_HEADER = "x-nawah-t3-thread"

/**
 * `POST /api/mcp`: Nawah's MCP server for Bots (JSON-RPC over HTTP, one message per request). The
 * connector token in `Authorization: Bearer` proves the computer; the T3 thread picks the Bot, which
 * must run on that computer. A missing, unknown or revoked token answers 401. Any other T3 thread on
 * the computer gets an empty tool list.
 */
const mcp = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const token = /^Bearer (.+)$/.exec(request.headers["authorization"] ?? "")?.[1]
  if (!token) return HttpServerResponse.empty({ status: 401 })
  const body = yield* request.json.pipe(Effect.option)
  if (body._tag === "None")
    return HttpServerResponse.jsonUnsafe(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400 },
    )
  const method = (body.value as { method?: unknown } | null)?.method
  const thread = request.headers[T3_THREAD_HEADER]?.trim() || null
  // Only listing waits for a brand-new thread; the agent lists its tools as it starts.
  const auth = yield* authenticate(token, thread, method === "tools/list" || method === "initialize")
  if (!auth) return HttpServerResponse.empty({ status: 401 })
  const answer = yield* handleMcp(auth.thread, body.value)
  return answer === null ? HttpServerResponse.empty({ status: 202 }) : HttpServerResponse.jsonUnsafe(answer)
})

export const McpRoutes = HttpRouter.add("POST", "/api/mcp", mcp)
