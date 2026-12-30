import { ChatRpcs, ConnectorRpcs, NawahRpcs, ReportRpcs, SummaryRpcs, type SessionResponse } from "@nawah/contracts"
import { Effect, Layer, type Scope } from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"

type Session = typeof SessionResponse.Type

/** `POST` JSON to the server; resolves to the status and decoded body (null for 204). */
export const post = async (baseUrl: string, path: string, body?: unknown, token?: string) => {
  const headers: Record<string, string> = { "content-type": "application/json" }
  if (token) headers["authorization"] = `Bearer ${token}`
  const init: RequestInit = { method: "POST", headers }
  if (body !== undefined) init.body = JSON.stringify(body)
  const res = await fetch(`${baseUrl}${path}`, init)
  const text = await res.text()
  return { status: res.status, json: text ? (JSON.parse(text) as unknown) : null }
}

export const signUp = (
  baseUrl: string,
  body: { email: string; password: string; handle: string; displayName: string },
) =>
  Effect.promise(() => post(baseUrl, "/api/auth/sign-up", body)).pipe(
    Effect.flatMap((r) =>
      r.status === 200
        ? Effect.succeed(r.json as Session)
        : Effect.die(`sign-up failed: ${r.status} ${JSON.stringify(r.json)}`),
    ),
  )

export const wsTicket = (baseUrl: string, token: string) =>
  Effect.promise(() => post(baseUrl, "/api/auth/ws-ticket", undefined, token)).pipe(
    Effect.map((r) => (r.json as { ticket: string }).ticket),
  )

const makeClient = RpcClient.make(NawahRpcs.merge(SummaryRpcs, ChatRpcs, ReportRpcs))
export type Client = Effect.Success<typeof makeClient>

/** A real `RpcClient` over WebSocket, opened with a fresh one-use ticket. Closes with the scope. */
export const connectWithTicket = (baseUrl: string, ticket: string): Effect.Effect<Client, never, Scope.Scope> =>
  Effect.gen(function* () {
    const url = `${baseUrl.replace(/^http/, "ws")}/rpc?ticket=${ticket}`
    const protocol = RpcClient.layerProtocolSocket().pipe(
      Layer.provide(Socket.layerWebSocket(url)),
      Layer.provide(Socket.layerWebSocketConstructorGlobal),
      Layer.provide(RpcSerialization.layerJson),
    )
    const context = yield* Layer.build(protocol)
    return yield* makeClient.pipe(Effect.provide(context))
  })

export const connect = (baseUrl: string, token: string) =>
  wsTicket(baseUrl, token).pipe(Effect.flatMap((ticket) => connectWithTicket(baseUrl, ticket)))

/** Bun's `WebSocket` takes `{ headers }`, which a connector needs for `Authorization: Bearer`. */
const BunWebSocket = WebSocket as unknown as new (url: string, init?: unknown) => Socket.WebSocketLike
const layerBunWebSocket = Layer.succeed(Socket.WebSocketConstructor)((url, options) =>
  options !== undefined && typeof options === "object" && "headers" in options
    ? new BunWebSocket(url, { headers: options.headers })
    : new BunWebSocket(url, options),
)

const makeConnectorClient = RpcClient.make(ConnectorRpcs)
export type ConnectorClient = Effect.Success<typeof makeConnectorClient>

/** A connector as the real one dials in: `GET /connector` with its bearer token. Closes with the scope. */
export const connectConnector = (baseUrl: string, token: string): Effect.Effect<ConnectorClient, never, Scope.Scope> =>
  Effect.gen(function* () {
    const url = `${baseUrl.replace(/^http/, "ws")}/connector`
    const protocol = RpcClient.layerProtocolSocket().pipe(
      Layer.provide(Socket.layerWebSocket(url, { headers: { Authorization: `Bearer ${token}` } })),
      Layer.provide(layerBunWebSocket),
      Layer.provide(RpcSerialization.layerJson),
    )
    const context = yield* Layer.build(protocol)
    return yield* makeConnectorClient.pipe(Effect.provide(context))
  })
