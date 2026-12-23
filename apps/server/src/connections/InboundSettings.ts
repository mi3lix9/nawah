import { Context, Effect } from "effect"
import { SqlClient } from "effect/sql"
import { randomToken } from "../util.ts"

/**
 * How public inbound endpoints treat their callers: the key web chat visitor tokens are signed with
 * (`WEB_CHAT_SECRET`; null: the one the database keeps, see `visitorSecret`), whether the client IP comes from
 * `x-forwarded-for` (only behind a proxy you run), and the per-Connection limits.
 */
export interface Inbound {
  readonly visitorSecret: string | null
  readonly trustProxy: boolean
  /** Messages one Connection takes per minute, all its contacts together. */
  readonly messagesPerMinute: number
  /** New contacts one Connection takes per hour. */
  readonly newContactsPerHour: number
}

export const InboundSettings = Context.Reference<Inbound>("@nawah/server/connections/InboundSettings", {
  defaultValue: () => ({
    visitorSecret: null,
    trustProxy: false,
    messagesPerMinute: 120,
    newContactsPerHour: 60,
  }),
})

/**
 * The key web chat visitor tokens are signed with. Without `WEB_CHAT_SECRET`, the first visitor makes one, and every
 * later start of this server finds it in the database: a visitor keeps their chat. Never logged or sent anywhere.
 */
export const visitorSecret = Effect.gen(function* () {
  const given = (yield* InboundSettings).visitorSecret
  if (given !== null) return given
  const sql = yield* SqlClient.SqlClient
  const [state] = yield* sql<{ secret: string | null }>`SELECT web_chat_secret AS secret FROM server_state`
  if (state?.secret) return state.secret
  const [made] = yield* sql<{ secret: string }>`
    UPDATE server_state SET web_chat_secret = COALESCE(web_chat_secret, ${randomToken()}) RETURNING web_chat_secret AS secret`
  return made!.secret
}).pipe(Effect.orDie)
