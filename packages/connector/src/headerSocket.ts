import { Layer } from "effect"
import * as Socket from "effect/socket/Socket"

/**
 * The `WebSocket` of Bun and Node takes `{ headers }` as its second argument, which the connector needs to send
 * `Authorization: Bearer` to Nawah. Effect's global constructor layer rejects option objects.
 */
const WebSocketWithInit = WebSocket as unknown as new (url: string, init?: unknown) => Socket.WebSocketLike

export const layerWebSocketWithHeaders = Layer.succeed(Socket.WebSocketConstructor)((url, options) =>
  options !== undefined && typeof options === "object" && "headers" in options
    ? new WebSocketWithInit(url, { headers: options.headers })
    : new WebSocketWithInit(url, options),
)
