import { emailDomainAllowed, type EmailCodePurpose, Invalid, RateLimited } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { randomInt } from "node:crypto"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { EmailSettings, isEmailAddress, sendWithResend } from "../connections/email.ts"
import { slidingLimiter } from "../connections/limiter.ts"
import { OutsideHttp } from "../connections/OutsideHttp.ts"
import { now } from "../util.ts"

const HOUR = 3_600_000
export const EMAIL_CODE = { ttlMs: 10 * 60_000, tries: 5, perAddress: 5, perIp: 20 } as const

/** Removes the codes older than an hour: long dead, and no longer counted against their address. */
export const pruneEmailCodes = Effect.fn("pruneEmailCodes")(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`DELETE FROM email_codes WHERE created_at <= ${(yield* now) - HOUR}`
}, Effect.orDie)

/**
 * Six-digit codes that prove an email address (specs/server-owner/SPEC.md §6). A code works for one purpose. Emails
 * are passed lowercase and trimmed, as `people.email` holds them.
 */
export class EmailCodes extends Context.Service<
  EmailCodes,
  {
    /**
     * Emails a new code, which replaces the last one. Answers before it looks anything up, so neither the answer nor
     * its timing tells whether the address has an account, may sign up, or had too many codes. RateLimited is about
     * the caller's IP alone; Invalid: this server sends no email.
     */
    request(email: string, purpose: EmailCodePurpose, ip: string): Effect.Effect<void, Invalid | RateLimited>
    /** Is this the address's live code? A wrong one costs a try; the code stays usable until `spend`. */
    check(email: string, purpose: EmailCodePurpose, code: string): Effect.Effect<boolean>
    /** Uses the code up, in the transaction of what it allows. False when it is no longer live: roll back. */
    spend(email: string, purpose: EmailCodePurpose, code: string): Effect.Effect<boolean>
  }
>()("@nawah/server/auth/EmailCodes") {
  static readonly layer = Layer.effect(
    EmailCodes,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { rules, serverName, emailFrom } = yield* OwnerSettingsRef
      const { resendApiKey } = yield* EmailSettings
      const http = yield* OutsideHttp
      const scope = yield* Effect.scope
      const perIp = slidingLimiter(EMAIL_CODE.perIp, HOUR)

      // Keyed: a million plain hashes are quickly tried, so a leaked table must not give the codes away.
      const hashOf = (email: string, purpose: EmailCodePurpose, code: string) =>
        new Bun.CryptoHasher("sha256", resendApiKey ?? "").update(`${purpose}:${email}:${code}`).digest("hex")

      /** Only a code that can lead somewhere is sent, so the server mails nobody at a stranger's wish. */
      const useful = (email: string, purpose: EmailCodePurpose) =>
        !isEmailAddress(email)
          ? Effect.succeed(false)
          : purpose === "sign-up"
            ? Effect.succeed(rules.signUp !== "closed" && emailDomainAllowed(email, rules.emailDomains))
            : Effect.map(sql`SELECT 1 FROM people WHERE email = ${email}`, (rows) => rows.length > 0)

      const send = Effect.fnUntraced(function* (
        apiKey: string,
        from: string,
        email: string,
        purpose: EmailCodePurpose,
      ) {
        if (!(yield* useful(email, purpose))) return
        const code = randomInt(1_000_000).toString().padStart(6, "0")
        const t = yield* now
        const stored = yield* sql.withTransaction(
          Effect.gen(function* () {
            // One request at a time per address, so two can't both pass the count or both leave a live code.
            yield* sql`SELECT pg_advisory_xact_lock(hashtextextended(${`email-code:${email}`}, 0))`
            const recent = yield* sql`SELECT 1 FROM email_codes WHERE email = ${email} AND created_at > ${t - HOUR}`
            if (recent.length >= EMAIL_CODE.perAddress) return false
            yield* sql`UPDATE email_codes SET expires_at = 0 WHERE email = ${email} AND purpose = ${purpose}`
            yield* sql`INSERT INTO email_codes (id, email, purpose, code_hash, created_at, expires_at)
                       VALUES (${Bun.randomUUIDv7()}, ${email}, ${purpose}, ${hashOf(email, purpose, code)}, ${t}, ${t + EMAIL_CODE.ttlMs})`
            return true
          }),
        )
        if (!stored) return
        const name = serverName ?? "Nawah"
        yield* sendWithResend(apiKey, {
          from,
          to: email,
          subject: `Your code for ${name}`,
          text: `${code} is your code to ${purpose === "sign-up" ? `sign up to ${name}` : `set a new password on ${name}`}. It works for 10 minutes.\n\nIf you didn't ask for it, ignore this email and don't share the code.`,
          messageId: `${Bun.randomUUIDv7()}@${from.split("@").at(-1)}`,
          inReplyTo: null,
          references: [],
        }).pipe(Effect.provideService(OutsideHttp, http))
      })

      const request = Effect.fn("EmailCodes.request")(function* (email: string, purpose: EmailCodePurpose, ip: string) {
        if (resendApiKey === null || emailFrom === null)
          return yield* new Invalid({ message: "This server can't send email. Ask its owner for help." })
        if (!perIp.hit(ip, yield* now)) return yield* new RateLimited({ retryAfterMs: HOUR })
        yield* send(resendApiKey, emailFrom, email, purpose).pipe(
          Effect.catchCause((cause) => Effect.logError("sending an email code failed", cause)),
          Effect.forkIn(scope),
        )
      })

      const check = Effect.fn("EmailCodes.check")(function* (email: string, purpose: EmailCodePurpose, code: string) {
        const t = yield* now
        const hash = hashOf(email, purpose, code)
        // One statement, so guesses sent at once can't share a try.
        const [row] = yield* sql<{ ok: boolean }>`
          UPDATE email_codes SET tries = tries + (code_hash <> ${hash})::int
          WHERE email = ${email} AND purpose = ${purpose} AND expires_at > ${t} AND tries < ${EMAIL_CODE.tries}
          RETURNING code_hash = ${hash} AS ok`
        return row?.ok ?? false
      }, Effect.orDie)

      const spend = Effect.fn("EmailCodes.spend")(function* (email: string, purpose: EmailCodePurpose, code: string) {
        const t = yield* now
        const rows = yield* sql`
          UPDATE email_codes SET expires_at = 0
          WHERE email = ${email} AND purpose = ${purpose} AND code_hash = ${hashOf(email, purpose, code)}
            AND expires_at > ${t} AND tries < ${EMAIL_CODE.tries}
          RETURNING id`
        return rows.length > 0
      }, Effect.orDie)

      return EmailCodes.of({ request, check, spend })
    }),
  )
}
