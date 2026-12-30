import { Forbidden, Invalid, known, type PersonId, type PolicyAgreement, type ServerInfo } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { BadSetting, OwnerSettingsRef } from "../config/ownerSettings.ts"
import { now } from "../util.ts"
import { isSafe, SAFETY } from "./safety.ts"

type About = Pick<
  ServerInfo,
  "operator" | "contact" | "privacyUrl" | "termsUrl" | "policiesVersion" | "policyNotice" | "safety" | "accountDeletion"
>

const DAY = 86_400_000
/** What the policies promise. */
const NOTICE_DAYS = 14

/**
 * Who runs this server and what people agree to (specs/policies/SPEC.md). Without an operator the server has no policies:
 * nobody is asked for anything, and everybody counts as having agreed.
 */
export class Policies extends Context.Service<
  Policies,
  {
    /** What `GET /api/info` says about it. */
    readonly about: About
    /** What people agree to now; null: nothing. */
    readonly version: string | null
    /** Writes down that they agreed to the policies as they are now. Joins the transaction it is called in. */
    record(personId: PersonId): Effect.Effect<void>
    /** True for a Bot, which posts as itself and is never asked: its tools run through the same handlers as a person's app. */
    agreed(personId: PersonId): Effect.Effect<boolean>
    /** Invalid when the policies changed since the person read them. */
    agree(personId: PersonId, agreement: PolicyAgreement): Effect.Effect<void, Invalid>
    /** Before a person posts. */
    requireAgreed(personId: PersonId): Effect.Effect<void, Forbidden>
  }
>()("@nawah/server/policies/Policies") {
  static readonly layer = Layer.effect(
    Policies,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { policies } = yield* OwnerSettingsRef
      const version = policies?.version ?? null

      // People see a notice from the first start with it. So one the server hasn't kept is shown first now, and must come
      // early enough; one it has kept did.
      const notice = policies?.notice ?? null
      const shown = notice && `${notice.from} ${notice.en}`
      const [state] = yield* sql<{ shown: string | null }>`SELECT policy_notice AS shown FROM server_state`
      if (state!.shown !== shown) {
        const earliest = Math.ceil((yield* now) / DAY + NOTICE_DAYS) * DAY
        if (notice && Date.parse(notice.from) < earliest)
          return yield* new BadSetting({
            message: `NAWAH_POLICIES_NOTICE_DATE must be ${new Date(earliest).toISOString().slice(0, 10)} or later, not "${notice.from}": people see this notice from today, and the policies promise ${NOTICE_DAYS} days. Another date or sentence counts as a new notice.`,
          })
        yield* sql`UPDATE server_state SET policy_notice = ${shown}`
      }
      const about: About =
        policies === null
          ? {
              operator: null,
              contact: null,
              privacyUrl: null,
              termsUrl: null,
              policiesVersion: null,
              policyNotice: null,
              safety: false,
              accountDeletion: SAFETY.accountDeletion,
            }
          : {
              operator: policies.facts.operator,
              contact: policies.facts.contact,
              privacyUrl: policies.facts.privacyUrl ?? `${policies.facts.site}/privacy`,
              termsUrl: policies.facts.termsUrl ?? `${policies.facts.site}/terms`,
              policiesVersion: version,
              policyNotice: policies.notice,
              safety: isSafe(SAFETY),
              accountDeletion: SAFETY.accountDeletion,
            }

      /** Who is known to have agreed, so that a message costs no query. The version can't change while the server runs. */
      const sure = new Set<PersonId>()

      const record = Effect.fn("Policies.record")(function* (personId: PersonId) {
        if (version === null) return
        yield* sql`INSERT INTO policy_agreements (person_id, version, agreed_at)
                   VALUES (${personId}, ${version}, ${yield* now}) ON CONFLICT DO NOTHING`
      }, Effect.orDie)

      const agreed = Effect.fn("Policies.agreed")(function* (personId: PersonId) {
        if (version === null || !personId.startsWith("p_") || sure.has(personId)) return true
        const rows = yield* sql`SELECT 1 FROM policy_agreements WHERE person_id = ${personId} AND version = ${version}`
        if (rows.length > 0) sure.add(personId)
        return rows.length > 0
      }, Effect.orDie)

      const agree = Effect.fn("Policies.agree")(function* (personId: PersonId, agreement: PolicyAgreement) {
        if (version === null) return
        if (agreement.version !== version) return yield* new Invalid(known("policies-changed"))
        yield* record(personId)
      })

      const requireAgreed = Effect.fn("Policies.requireAgreed")(function* (personId: PersonId) {
        if (!(yield* agreed(personId))) return yield* new Forbidden(known("agree-first"))
      })

      return Policies.of({ about, version, record, agreed, agree, requireAgreed })
    }),
  )
}
