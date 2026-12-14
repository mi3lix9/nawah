import {
  Conflict,
  Unauthenticated,
  type PersonId,
  type SessionResponse,
  type SignInRequest,
  type SignUpRequest,
} from "@nawah/contracts"
import { Context, Effect, Layer, type Schema } from "effect"
import { SqlClient } from "effect/sql"
import { toPerson, type PersonRow } from "../people/rows.ts"
import { avatarColor, newId, now, randomToken, sha256 } from "../util.ts"

export const SESSION_TTL_MS = 30 * 86_400_000
export const TICKET_TTL_MS = 60_000

type Session = typeof SessionResponse.Type

const hash = (password: string) => Effect.promise(() => Bun.password.hash(password, { algorithm: "argon2id" }))
const verify = (password: string, hashed: string) => Effect.promise(() => Bun.password.verify(password, hashed))

export class AuthService extends Context.Service<
  AuthService,
  {
    signUp(req: Schema.Schema.Type<typeof SignUpRequest>): Effect.Effect<Session, Conflict>
    signIn(req: Schema.Schema.Type<typeof SignInRequest>): Effect.Effect<Session, Unauthenticated>
    signOut(token: string): Effect.Effect<void>
    /** The person behind a session token; fails when it is unknown or expired. */
    authenticate(token: string): Effect.Effect<PersonId, Unauthenticated>
    /** A one-use ticket, valid 60 s, for `GET /rpc?ticket=`. */
    issueTicket(personId: PersonId): Effect.Effect<string>
    /** Consumes a ticket. Exactly one caller wins; unknown, used and expired tickets fail. */
    redeemTicket(ticket: string): Effect.Effect<PersonId, Unauthenticated>
  }
>()("@nawah/server/auth/AuthService") {
  static readonly layer = Layer.effect(
    AuthService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      // Verified for unknown emails too, so a wrong email costs the same as a wrong password.
      const dummyHash = yield* hash("nawah-dummy-password")

      const startSession = Effect.fnUntraced(function* (personId: PersonId) {
        const token = randomToken()
        const t = yield* now
        const expiresAt = t + SESSION_TTL_MS
        yield* sql`INSERT INTO sessions (token_hash, person_id, created_at, expires_at)
                   VALUES (${sha256(token)}, ${personId}, ${t}, ${expiresAt})`
        const [row] =
          yield* sql<PersonRow>`SELECT id, handle, display_name, avatar_color, created_at FROM people WHERE id = ${personId}`
        return { token, person: toPerson(row!), expiresAt }
      })

      const signUp = Effect.fn("AuthService.signUp")(
        function* (req: Schema.Schema.Type<typeof SignUpRequest>) {
          const email = req.email.trim().toLowerCase()
          const taken =
            yield* sql`SELECT 1 FROM people WHERE email = ${email} OR handle = ${req.handle} OR handle IN (SELECT handle FROM bots)`
          if (taken.length > 0) return yield* new Conflict({ message: "Email or handle already taken" })
          const id = newId("p") as PersonId
          const passwordHash = yield* hash(req.password)
          const t = yield* now
          yield* sql`INSERT INTO people (id, handle, display_name, avatar_color, email, password_hash, created_at)
                   VALUES (${id}, ${req.handle}, ${req.displayName}, ${avatarColor(id)}, ${email}, ${passwordHash}, ${t})`.pipe(
            Effect.catchTag("SqlError", () => Effect.fail(new Conflict({ message: "Email or handle already taken" }))),
          )
          yield* sql`INSERT INTO person_status (person_id) VALUES (${id})`
          return yield* startSession(id)
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const signIn = Effect.fn("AuthService.signIn")(
        function* (req: Schema.Schema.Type<typeof SignInRequest>) {
          const email = req.email.trim().toLowerCase()
          const [row] = yield* sql<{
            id: string
            passwordHash: string
          }>`SELECT id, password_hash FROM people WHERE email = ${email}`
          const ok = yield* verify(req.password, row?.passwordHash ?? dummyHash)
          if (!row || !ok) return yield* new Unauthenticated({})
          return yield* startSession(row.id as PersonId)
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const signOut = (token: string) =>
        sql`DELETE FROM sessions WHERE token_hash = ${sha256(token)}`.pipe(Effect.asVoid, Effect.orDie)

      const authenticate = Effect.fn("AuthService.authenticate")(
        function* (token: string) {
          const t = yield* now
          const [row] = yield* sql<{ personId: string; expiresAt: number }>`
          SELECT person_id, expires_at FROM sessions WHERE token_hash = ${sha256(token)}`
          if (!row) return yield* new Unauthenticated({})
          if (row.expiresAt <= t) {
            yield* sql`DELETE FROM sessions WHERE token_hash = ${sha256(token)}`
            return yield* new Unauthenticated({})
          }
          return row.personId as PersonId
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const issueTicket = Effect.fn("AuthService.issueTicket")(function* (personId: PersonId) {
        const ticket = randomToken()
        const t = yield* now
        yield* sql`INSERT INTO ws_tickets (ticket_hash, person_id, expires_at) VALUES (${sha256(ticket)}, ${personId}, ${t + TICKET_TTL_MS})`
        // Housekeeping: tickets are useless after a minute.
        yield* sql`DELETE FROM ws_tickets WHERE expires_at < ${t - TICKET_TTL_MS}`
        return ticket
      }, Effect.orDie)

      const redeemTicket = Effect.fn("AuthService.redeemTicket")(
        function* (ticket: string) {
          const t = yield* now
          // One statement: of two racing redeems exactly one sees `used_at IS NULL`.
          const [row] = yield* sql<{ personId: string }>`
          UPDATE ws_tickets SET used_at = ${t}
          WHERE ticket_hash = ${sha256(ticket)} AND used_at IS NULL AND expires_at > ${t}
          RETURNING person_id`
          if (!row) return yield* new Unauthenticated({})
          return row.personId as PersonId
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      return AuthService.of({ signUp, signIn, signOut, authenticate, issueTicket, redeemTicket })
    }),
  )
}
