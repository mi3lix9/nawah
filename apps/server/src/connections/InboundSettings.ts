import { Context } from "effect"
import { randomToken } from "../util.ts"

/** Made once per process: a dev server without `WEB_CHAT_SECRET` signs with it (visitor tokens die on restart). */
const DEV_SECRET = randomToken()

/**
 * How public inbound endpoints treat their callers: the key web chat visitor tokens are signed with, whether the
 * client IP comes from `x-forwarded-for` (only behind a proxy you run), and the per-Connection limits.
 */
export interface Inbound {
  readonly visitorSecret: string
  readonly trustProxy: boolean
  /** Messages one Connection takes per minute, all its contacts together. */
  readonly messagesPerMinute: number
  /** New contacts one Connection takes per hour. */
  readonly newContactsPerHour: number
}

export const InboundSettings = Context.Reference<Inbound>("@nawah/server/connections/InboundSettings", {
  defaultValue: () => ({
    visitorSecret: DEV_SECRET,
    trustProxy: false,
    messagesPerMinute: 120,
    newContactsPerHour: 60,
  }),
})
