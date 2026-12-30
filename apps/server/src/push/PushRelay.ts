import type { RelayAddress, RelayRegister } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { randomBytes } from "node:crypto"
import { now, sha256 } from "../util.ts"
import { type Outcome, PushSender, type RelayedPhone } from "./PushSender.ts"

export const RELAY_LIMITS = {
  perMinute: 10,
  perDay: 500,
  inAll: 100_000,
  registrationsPerHour: 300,
  sendsPerMinute: 600,
} as const
/** Google ends a token that no app has used for this long, too. */
const FORGET_AFTER_MS = 270 * 86_400_000
const MINUTE = 60_000
const DAY = 86_400_000

export type Relayed = Outcome | { readonly _tag: "limited"; readonly afterMs: number }

/**
 * The relay (specs/bot-summaries/PUSH.md): servers that have no key for the app from the stores reach its phones through
 * here. It knows a phone by an address that says nothing, and can only say that a message came.
 */
export class PushRelay extends Context.Service<
  PushRelay,
  {
    /** An address for this phone: the one it has while its token is the same, else a new one, which ends the old. */
    register(phone: RelayRegister): Effect.Effect<RelayAddress>
    send(address: RelayAddress): Effect.Effect<Relayed>
    forget(address: RelayAddress): Effect.Effect<void>
  }
>()("@nawah/server/push/PushRelay") {
  static readonly layer = Layer.effect(
    PushRelay,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const sender = yield* PushSender
      const drop = (hash: string) => sql`DELETE FROM push_relay_phones WHERE address_hash = ${hash}`

      const register = Effect.fn("PushRelay.register")(function* (phone: RelayRegister) {
        const t = yield* now
        const token = sha256(phone.token)
        yield* sql`DELETE FROM push_relay_phones WHERE seen_at < ${t - FORGET_AFTER_MS}`
        if (phone.address !== undefined) {
          const kept = yield* sql`
            UPDATE push_relay_phones SET language = ${phone.language}, seen_at = ${t}
            WHERE address_hash = ${sha256(phone.address)} AND token_hash = ${token} AND kind = ${phone.kind}
            RETURNING 1`
          if (kept.length > 0) return phone.address
          // Its token changed: the old one is no use to anybody.
          yield* drop(sha256(phone.address))
        }
        const address = `pr_${randomBytes(32).toString("base64url")}`
        // The counts stay, so a new address is no way around the limits.
        yield* sql`
          INSERT INTO push_relay_phones (address_hash, kind, token, token_hash, language, seen_at)
          VALUES (${sha256(address)}, ${phone.kind}, ${phone.token}, ${token}, ${phone.language}, ${t})
          ON CONFLICT (token_hash) DO UPDATE SET address_hash = EXCLUDED.address_hash, kind = EXCLUDED.kind,
            language = EXCLUDED.language, seen_at = EXCLUDED.seen_at`
        return address
      }, Effect.orDie)

      const send = Effect.fn("PushRelay.send")(function* (address: RelayAddress) {
        const t = yield* now
        const hash = sha256(address)
        const [minute, day] = [Math.floor(t / MINUTE), Math.floor(t / DAY)]
        const tomorrow = { _tag: "limited", afterMs: (day + 1) * DAY - t } as const
        const [phone] = yield* sql<RelayedPhone & { sentMinute: number; sentToday: number }>`
          UPDATE push_relay_phones SET
            sent_today = CASE WHEN day = ${day} THEN sent_today ELSE 0 END + 1, day = ${day},
            sent_minute = CASE WHEN minute = ${minute} THEN sent_minute ELSE 0 END + 1, minute = ${minute}
          WHERE address_hash = ${hash}
            AND (day <> ${day} OR sent_today < ${RELAY_LIMITS.perDay})
            AND (minute <> ${minute} OR sent_minute < ${RELAY_LIMITS.perMinute})
          RETURNING kind, token AS address, language, sent_minute, sent_today`
        if (!phone) {
          const [full] = yield* sql<{ today: boolean }>`
            SELECT day = ${day} AND sent_today >= ${RELAY_LIMITS.perDay} AS today
            FROM push_relay_phones WHERE address_hash = ${hash}`
          if (!full) return { _tag: "gone" } as const
          return full.today ? tomorrow : ({ _tag: "limited", afterMs: (minute + 1) * MINUTE - t } as const)
        }
        const full = yield* sql`SELECT 1 FROM push_relay_days WHERE day = ${day} AND sent >= ${RELAY_LIMITS.inAll}`
        if (full.length > 0) return tomorrow
        const outcome = yield* sender.sendRelayed(phone)
        // Only what arrived counts for all: made-up phones must not use up everybody's day.
        if (outcome._tag === "sent")
          yield* sql`
            INSERT INTO push_relay_days AS d (day, sent) VALUES (${day}, 1)
            ON CONFLICT (day) DO UPDATE SET sent = d.sent + 1`
        if (outcome._tag === "gone") yield* drop(hash)
        return outcome
      }, Effect.orDie)

      const forget = Effect.fn("PushRelay.forget")(
        (address: RelayAddress) => Effect.asVoid(drop(sha256(address))),
        Effect.orDie,
      )

      return PushRelay.of({ register, send, forget })
    }),
  )
}
