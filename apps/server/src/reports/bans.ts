import { Context, Effect } from "effect"
import { SqlClient } from "effect/sql"
import { now, randomToken } from "../util.ts"

/** `NAWAH_BAN_SECRET`; null: the one the database keeps. */
export const BanSecret = Context.Reference<string | null>("@nawah/server/reports/BanSecret", {
  defaultValue: () => null,
})

const secret = Effect.gen(function* () {
  const given = yield* BanSecret
  if (given !== null) return given
  const sql = yield* SqlClient.SqlClient
  const [made] = yield* sql<{ secret: string }>`
    UPDATE server_state SET ban_secret = COALESCE(ban_secret, ${randomToken()}) RETURNING ban_secret AS secret`
  return made!.secret
})

/** One mailbox, one hash: `bob+2@` lands in `bob@`'s. */
const mailbox = (email: string) =>
  email
    .trim()
    .toLowerCase()
    .replace(/\+[^@]*@/, "@")
const hashOf = (key: string, email: string) => new Bun.CryptoHasher("sha256", key).update(mailbox(email)).digest("hex")

/** Keeps the address from signing up again, until `until` (null: for good), whatever becomes of the account. */
export const banEmail = Effect.fnUntraced(function* (email: string, until: number | null) {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    INSERT INTO banned_emails (hash, until) VALUES (${hashOf(yield* secret, email)}, ${until})
    ON CONFLICT (hash) DO UPDATE SET until = EXCLUDED.until`
})

export const unbanEmail = Effect.fnUntraced(function* (email: string) {
  const sql = yield* SqlClient.SqlClient
  yield* sql`DELETE FROM banned_emails WHERE hash = ${hashOf(yield* secret, email)}`
})

export const isEmailBanned = Effect.fnUntraced(function* (email: string) {
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql`
    SELECT 1 FROM banned_emails WHERE hash = ${hashOf(yield* secret, email)} AND (until IS NULL OR until > ${yield* now})`
  return rows.length > 0
}, Effect.orDie)
