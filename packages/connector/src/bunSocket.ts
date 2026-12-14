import { Layer } from "effect"
import * as Socket from "effect/socket/Socket"

/**
 * Bun's `WebSocket` takes `{ headers }` as its second argument, which the connector needs to send
 * `Authorization: Bearer` to Nawah. Effect's global constructor layer rejects option objects.
 */
const BunWebSocket = WebSocket as unknown as new (url: string, init?: unknown) => Socket.WebSocketLike

export const layerBunWebSocketConstructor = Layer.succeed(Socket.WebSocketConstructor)((url, options) =>
  options !== undefined && typeof options === "object" && "headers" in options
    ? new BunWebSocket(url, { headers: options.headers })
    : new BunWebSocket(url, options),
)
