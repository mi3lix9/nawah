import {
  Conflict,
  Unauthenticated,
  type PersonId,
  type SessionResponse,
  type SignInRequest,
  type SignUpRequest,
} from "@nawah/contracts"
import { Context, Deferred, Effect, Layer, type Schema } from "effect"
import { SqlClient } from "effect/sql"
import { PERSON_COLUMNS, PERSON_FROM, toPerson, type PersonRow } from "../people/rows.ts"
import { avatarColor, newId, now, randomToken, sha256 } from "../util.ts"

export const SESSION_TTL_MS = 30 * 86_400_000
export const TICKET_TTL_MS = 60_000
const SESSION_CHECK_EVERY = "30 seconds"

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
    /** A one-use ticket, valid 60 s, for `GET /rpc?ticket=`. It belongs to the session `token` names. */
    issueTicket(token: string): Effect.Effect<string, Unauthenticated>
    /**
     * Consumes a ticket. Exactly one caller wins; unknown, used and expired tickets fail, and so does a
     * ticket whose session was signed out or expired.
     */
    redeemTicket(ticket: string): Effect.Effect<{ personId: PersonId; sessionHash: string }, Unauthenticated>
    /** Completes once the session is signed out or expired (checked every 30 s); an open socket ends then. */
    sessionEnded(sessionHash: string): Effect.Effect<void>
  }
>()("@nawah/server/auth/AuthService") {
  static readonly layer = Layer.effect(
    AuthService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      // Verified for unknown emails too, so a wrong email costs the same as a wrong password.
      const dummyHash = yield* hash("nawah-dummy-password")

      /** Sockets waiting on a session, by session hash: sign-out wakes them at once. */
      const watchers = new Map<string, Set<Deferred.Deferred<void>>>()

      const startSession = Effect.fnUntraced(function* (personId: PersonId) {
        const token = randomToken()
        const t = yield* now
        const expiresAt = t + SESSION_TTL_MS
        // Housekeeping: expired sessions are never read again, so sign-in clears them.
        yield* sql`DELETE FROM sessions WHERE expires_at <= ${t}`
        yield* sql`INSERT INTO sessions (token_hash, person_id, created_at, expires_at)
                   VALUES (${sha256(token)}, ${personId}, ${t}, ${expiresAt})`
        const [row] =
          yield* sql<PersonRow>`SELECT ${sql.unsafe(PERSON_COLUMNS)} FROM ${sql.unsafe(PERSON_FROM)} WHERE id = ${personId}`
        return { token, person: toPerson(row!), expiresAt }
      })

      const signUp = Effect.fn("AuthService.signUp")(
        function* (req: Schema.Schema.Type<typeof SignUpRequest>) {
          const email = req.email.trim().toLowerCase()
          const taken =
            yield* sql`SELECT 1 FROM people WHERE email = ${email} UNION ALL SELECT 1 FROM accounts WHERE handle = ${req.handle}`
          if (taken.length > 0) return yield* new Conflict({ message: "Email or handle already taken" })
          const id = newId("p") as PersonId
          const passwordHash = yield* hash(req.password)
          const t = yield* now
          yield* sql
            .withTransaction(
              Effect.gen(function* () {
                yield* sql`INSERT INTO accounts (id, kind, handle, display_name, avatar_color)
                           VALUES (${id}, 'person', ${req.handle}, ${req.displayName}, ${avatarColor(id)})`
                yield* sql`INSERT INTO people (id, email, password_hash, created_at)
                           VALUES (${id}, ${email}, ${passwordHash}, ${t})`
                yield* sql`INSERT INTO person_status (person_id) VALUES (${id})`
              }),
            )
            .pipe(
              // A racing sign-up or Bot create took the email or handle: the unique indexes decide.
              Effect.catchTag("SqlError", () =>
                Effect.fail(new Conflict({ message: "Email or handle already taken" })),
              ),
            )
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

      const signOut = Effect.fn("AuthService.signOut")(function* (token: string) {
        const hash = sha256(token)
        yield* sql`DELETE FROM sessions WHERE token_hash = ${hash}`
        for (const d of watchers.get(hash) ?? []) yield* Deferred.succeed(d, undefined)
      }, Effect.orDie)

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

      const issueTicket = Effect.fn("AuthService.issueTicket")(
        function* (token: string) {
          const personId = yield* authenticate(token)
          const ticket = randomToken()
          const t = yield* now
          yield* sql`INSERT INTO ws_tickets (ticket_hash, person_id, session_hash, expires_at)
                     VALUES (${sha256(ticket)}, ${personId}, ${sha256(token)}, ${t + TICKET_TTL_MS})`
          // Housekeeping: tickets are useless after a minute.
          yield* sql`DELETE FROM ws_tickets WHERE expires_at < ${t - TICKET_TTL_MS}`
          return ticket
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const redeemTicket = Effect.fn("AuthService.redeemTicket")(
        function* (ticket: string) {
          const t = yield* now
          // One statement: of two racing redeems exactly one sees `used_at IS NULL`; the session must still be alive.
          const [row] = yield* sql<{ personId: string; sessionHash: string }>`
          UPDATE ws_tickets SET used_at = ${t}
          WHERE ticket_hash = ${sha256(ticket)} AND used_at IS NULL AND expires_at > ${t}
            AND session_hash IN (SELECT token_hash FROM sessions WHERE expires_at > ${t})
          RETURNING person_id, session_hash`
          if (!row) return yield* new Unauthenticated({})
          return { personId: row.personId as PersonId, sessionHash: row.sessionHash }
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const sessionEnded = (sessionHash: string): Effect.Effect<void> =>
        Effect.suspend(() => {
          const signedOut = Deferred.makeUnsafe<void>()
          const set = watchers.get(sessionHash) ?? new Set()
          set.add(signedOut)
          watchers.set(sessionHash, set)
          const expired = Effect.gen(function* () {
            while (true) {
              yield* Effect.sleep(SESSION_CHECK_EVERY)
              const t = yield* now
              const rows = yield* sql`SELECT 1 FROM sessions WHERE token_hash = ${sessionHash} AND expires_at > ${t}`
              if (rows.length === 0) return
            }
          }).pipe(Effect.orDie)
          return Effect.raceFirst(Deferred.await(signedOut), expired).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                set.delete(signedOut)
                if (set.size === 0) watchers.delete(sessionHash)
              }),
            ),
          )
        })

      return AuthService.of({ signUp, signIn, signOut, authenticate, issueTicket, redeemTicket, sessionEnded })
    }),
  )
}
