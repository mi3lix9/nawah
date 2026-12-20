import { Layer } from "effect"
import { EmailRoutes } from "./emailInbound.ts"
import { WebChatRoutes } from "./webChat.ts"
import { WebhookRoutes } from "./webhook.ts"

/** The public endpoints of Connections (no sign-in): inbound hooks and the web chat. */
export const ConnectionRoutes = Layer.mergeAll(WebhookRoutes, EmailRoutes, WebChatRoutes)
