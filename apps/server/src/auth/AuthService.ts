import {
  Invalid,
  isReservedHandle,
  SUMMARY_HANDLE_PREFIX,
  NotFound,
  Unauthenticated,
  type GroupMember,
  type MyDecision,
  type PersonId,
  type SessionId,
  type SessionInfo,
  type SessionResponse,
  type SignInRequest,
  type SignUpRequest,
} from "@nawah/contracts"
import { Context, Data, Deferred, Effect, Layer, type Schema } from "effect"
import { SqlClient, type SqlError } from "effect/sql"
import { PERSON_COLUMNS, PERSON_FROM, toPerson, type PersonRow } from "../people/rows.ts"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { WordFilter } from "../safety/WordFilter.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { avatarColor, newId, now, randomToken, sha256 } from "../util.ts"

export const TICKET_TTL_MS = 60_000
const DAY_MS = 86_400_000
const SESSION_CHECK_EVERY = "30 seconds"

type Session = typeof SessionResponse.Type

/** Sign-up refused: another account already has this email, or this handle. */
export class Taken extends Data.TaggedError("Taken")<{ readonly field: "email" | "handle" }> {}

/** The server's rules keep this person out (`Admission`). `field` names the sign-up field at fault. */
export class Refused extends Data.TaggedError("Refused")<{
  readonly field?: "inviteCode" | "emailCode" | "email" | "setupCode" | "displayName" | "handle"
  readonly message: string
  /** Why, for someone banned whose password was right: they can appeal it. */
  readonly ban?: MyDecision
}> {}

/** Whose password was just checked or set: `startSession` refuses it if the password changed since. */
export interface Verified {
  readonly personId: PersonId
  readonly passwordHash: string
}

/** As `people.email` holds it. */
export const normalEmail = (email: string) => email.trim().toLowerCase()

/** A handle base from a name or an email's local part: `Ann Lee` → `annlee`; null when under 3 characters. */
export const handleBase = (text: string) => {
  const slug = text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 25)
  return slug.length >= 3 ? slug : null
}

const hash = (password: string) => Effect.promise(() => Bun.password.hash(password, { algorithm: "argon2id" }))
const verify = (password: string, hashed: string) => Effect.promise(() => Bun.password.verify(password, hashed))

export class AuthService extends Context.Service<
  AuthService,
  {
    /**
     * Without a handle it picks a free one from the name, else the email (`annlee`, then `annlee_4821`). Taken says
     * which field another account has. `alongside` runs in the account's transaction (it may run again when a picked
     * handle was lost to a race) and answers the membership it made, if any. Checks no rule: `Admission` decides.
     */
    createAccount(
      req: Schema.Schema.Type<typeof SignUpRequest>,
      alongside: (personId: PersonId) => Effect.Effect<GroupMember | null, Refused>,
    ): Effect.Effect<Verified & { readonly joined: GroupMember | null }, Taken | Refused>
    /** The same failure, at the same cost, for an unknown email and a wrong password. */
    verifyPassword(email: string, password: string): Effect.Effect<Verified, Unauthenticated>
    /** `device` is the label stored with the new session (see `deviceLabel`). */
    startSession(who: Verified, device: string | null): Effect.Effect<Session, Unauthenticated>
    /** Signs out every session. `alongside` runs in the same transaction; its refusal changes nothing. */
    resetPassword(
      email: string,
      next: string,
      alongside: Effect.Effect<void, Refused>,
    ): Effect.Effect<Verified, Refused | Unauthenticated>
    /** `createAccount` and a session, whatever the server's rules; people come in through `Admission`. */
    signUp(req: Schema.Schema.Type<typeof SignUpRequest>, device?: string | null): Effect.Effect<Session, Taken>
    /** `verifyPassword` and a session, whatever the server's rules; people come in through `Admission`. */
    signIn(
      req: Schema.Schema.Type<typeof SignInRequest>,
      device?: string | null,
    ): Effect.Effect<Session, Unauthenticated>
    signOut(token: string): Effect.Effect<void>
    /** The person behind a session token; fails when it is unknown or expired, or they are no longer in the workspace. */
    authenticate(token: string): Effect.Effect<PersonId, Unauthenticated>
    /** A one-use ticket, valid 60 s, for `GET /rpc?ticket=`. It belongs to the session `token` names. */
    issueTicket(token: string): Effect.Effect<string, Unauthenticated>
    /**
     * Consumes a ticket. Exactly one caller wins; unknown, used and expired tickets fail, and so does a
     * ticket whose session was signed out or expired, or whose person is no longer in the workspace.
     */
    redeemTicket(
      ticket: string,
    ): Effect.Effect<{ personId: PersonId; sessionHash: string; sessionId: SessionId }, Unauthenticated>
    /** Completes once the session is signed out or expired (checked every 30 s); an open socket ends then. */
    sessionEnded(sessionHash: string): Effect.Effect<void>
    /** The person's unexpired sessions, newest first; `currentId` is marked `current`. */
    sessions(personId: PersonId, currentId: SessionId): Effect.Effect<Array<SessionInfo>>
    /** Signs out one of the person's own sessions and closes its socket; another person's id is NotFound. */
    revokeSession(personId: PersonId, sessionId: SessionId): Effect.Effect<void, NotFound>
    revokeOtherSessions(personId: PersonId, currentId: SessionId): Effect.Effect<void>
    /** Signs the person out everywhere and closes their sockets: they are no longer in the workspace. */
    endSessions(personId: PersonId): Effect.Effect<void>
    /** For what needs the password of someone who is signed in. */
    checkPassword(personId: PersonId, password: string): Effect.Effect<Verified, Unauthenticated>
    /** Closes the sockets of sessions that the caller deleted, after the commit. */
    closeSockets(sessionHashes: ReadonlyArray<string>): Effect.Effect<void>
    /** Invalid when `current` is wrong. Signs out every session but `currentId`. */
    changePassword(
      personId: PersonId,
      currentId: SessionId,
      current: string,
      next: string,
    ): Effect.Effect<void, Invalid>
  }
>()("@nawah/server/auth/AuthService") {
  static readonly layer = Layer.effect(
    AuthService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const filter = yield* WordFilter
      const { sessionDays } = yield* OwnerSettingsRef
      // Verified for unknown emails too, so a wrong email costs the same as a wrong password.
      const dummyHash = yield* hash("nawah-dummy-password")

      /** Sockets waiting on a session, by session hash: sign-out wakes them at once. */
      const watchers = new Map<string, Set<Deferred.Deferred<void>>>()

      const wake = (hashes: ReadonlyArray<{ tokenHash: string }>) =>
        Effect.forEach(
          hashes.flatMap((h) => [...(watchers.get(h.tokenHash) ?? [])]),
          (d) => Deferred.succeed(d, undefined),
          { discard: true },
        )

      const startSession = Effect.fn("AuthService.startSession")(
        function* ({ personId, passwordHash }: Verified, device: string | null) {
          const token = randomToken()
          const t = yield* now
          const expiresAt = t + sessionDays * DAY_MS
          // Housekeeping: expired sessions are never read again, so sign-in clears them.
          yield* sql`DELETE FROM sessions WHERE expires_at <= ${t}`
          yield* sql.withTransaction(
            Effect.gen(function* () {
              // FOR SHARE waits for a password change in flight, then sees its new hash: either the change
              // deletes this session, or this session is never made.
              const same =
                yield* sql`SELECT 1 FROM people WHERE id = ${personId} AND password_hash = ${passwordHash} FOR SHARE`
              if (same.length === 0) return yield* new Unauthenticated({})
              yield* sql`INSERT INTO sessions (token_hash, id, person_id, device, created_at, expires_at)
                       VALUES (${sha256(token)}, ${Bun.randomUUIDv7()}, ${personId}, ${device}, ${t}, ${expiresAt})`
            }),
          )
          const [row] =
            yield* sql<PersonRow>`SELECT ${sql.unsafe(PERSON_COLUMNS)} FROM ${sql.unsafe(PERSON_FROM)} WHERE id = ${personId}`
          return { token, person: toPerson(row!), expiresAt }
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const createAccount = Effect.fn("AuthService.createAccount")(
        function* (
          req: Schema.Schema.Type<typeof SignUpRequest>,
          alongside: (personId: PersonId) => Effect.Effect<GroupMember | null, Refused>,
        ) {
          const email = normalEmail(req.email)
          const emailTaken = sql`SELECT 1 FROM people WHERE email = ${email}`.pipe(Effect.map((r) => r.length > 0))
          const handleFree = (h: string) =>
            isReservedHandle(h)
              ? Effect.succeed(false)
              : sql`SELECT 1 FROM accounts WHERE handle = ${h} UNION ALL SELECT 1 FROM channels WHERE handle = ${h}`.pipe(
                  Effect.map((r) => r.length === 0),
                )
          if (yield* emailTaken) return yield* new Taken({ field: "email" })
          const slug = handleBase(req.displayName) ?? handleBase(email.split("@")[0]!) ?? "user"
          // No number after it would free a reserved prefix, nor a banned word.
          const base = slug.startsWith(SUMMARY_HANDLE_PREFIX) || (yield* filter.breaks([slug])) ? "user" : slug
          /** The first free of `base`, then `base_1234`s. */
          const pickHandle = Effect.gen(function* () {
            let h = base
            while (!(yield* handleFree(h))) h = `${base}_${1000 + Math.floor(Math.random() * 9000)}`
            return h
          })
          if (req.handle !== undefined && !(yield* handleFree(req.handle))) return yield* new Taken({ field: "handle" })
          const id = newId("p") as PersonId
          const passwordHash = yield* hash(req.password)
          const t = yield* now
          const insert = (handle: string) =>
            sql.withTransaction(
              Effect.gen(function* () {
                yield* sql`INSERT INTO accounts (id, kind, handle, display_name, avatar_color)
                           VALUES (${id}, 'person', ${handle}, ${req.displayName}, ${avatarColor(id)})`
                yield* sql`INSERT INTO people (id, email, password_hash, created_at)
                           VALUES (${id}, ${email}, ${passwordHash}, ${t})`
                yield* sql`INSERT INTO person_status (person_id) VALUES (${id})`
                return yield* alongside(id)
              }),
            )
          // A racing sign-up or Bot create took the email or handle: the unique indexes decide. A handle the server
          // picked is picked again (a few times), so the person never hears about a handle they didn't type.
          const attempt = (tries: number): Effect.Effect<GroupMember | null, Taken | Refused | SqlError.SqlError> =>
            Effect.flatMap(req.handle !== undefined ? Effect.succeed(req.handle) : pickHandle, insert).pipe(
              Effect.catchTag("SqlError", () =>
                Effect.flatMap(emailTaken, (e) =>
                  e
                    ? Effect.fail(new Taken({ field: "email" }))
                    : req.handle === undefined && tries < 5
                      ? attempt(tries + 1)
                      : Effect.fail(new Taken({ field: "handle" })),
                ),
              ),
            )
          return { personId: id, passwordHash, joined: yield* attempt(0) }
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const signUp = Effect.fn("AuthService.signUp")(function* (
        req: Schema.Schema.Type<typeof SignUpRequest>,
        device: string | null = null,
      ) {
        const who = yield* createAccount(req, () => Effect.succeed(null)).pipe(Effect.catchTag("Refused", Effect.die))
        return yield* startSession(who, device).pipe(Effect.catchTag("Unauthenticated", Effect.die))
      })

      const verifyPassword = Effect.fn("AuthService.verifyPassword")(
        function* (email: string, password: string) {
          const [row] = yield* sql<{
            personId: PersonId
            passwordHash: string
          }>`SELECT id AS person_id, password_hash FROM people WHERE email = ${normalEmail(email)}`
          const ok = yield* verify(password, row?.passwordHash ?? dummyHash)
          if (!row || !ok) return yield* new Unauthenticated({})
          return row
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const signIn = Effect.fn("AuthService.signIn")(function* (
        req: Schema.Schema.Type<typeof SignInRequest>,
        device: string | null = null,
      ) {
        return yield* startSession(yield* verifyPassword(req.email, req.password), device)
      })

      const signOut = Effect.fn("AuthService.signOut")(function* (token: string) {
        const hash = sha256(token)
        yield* sql`DELETE FROM sessions WHERE token_hash = ${hash}`
        for (const d of watchers.get(hash) ?? []) yield* Deferred.succeed(d, undefined)
      }, Effect.orDie)

      const authenticate = Effect.fn("AuthService.authenticate")(
        function* (token: string) {
          const t = yield* now
          const [row] = yield* sql<{ personId: string; expiresAt: number }>`
          SELECT person_id, expires_at FROM sessions
          WHERE token_hash = ${sha256(token)} AND ${workspace.isMember(sql`sessions.person_id`)}`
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
          const [row] = yield* sql<{ personId: string; sessionHash: string; sessionId: string }>`
          UPDATE ws_tickets SET used_at = ${t}
          WHERE ticket_hash = ${sha256(ticket)} AND used_at IS NULL AND expires_at > ${t}
            AND session_hash IN (SELECT token_hash FROM sessions WHERE expires_at > ${t})
            AND ${workspace.isMember(sql`ws_tickets.person_id`)}
          RETURNING person_id, session_hash,
            (SELECT id FROM sessions WHERE token_hash = ws_tickets.session_hash) AS session_id`
          if (!row) return yield* new Unauthenticated({})
          return {
            personId: row.personId as PersonId,
            sessionHash: row.sessionHash,
            sessionId: row.sessionId as SessionId,
          }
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

      const sessions = Effect.fn("AuthService.sessions")(function* (personId: PersonId, currentId: SessionId) {
        const t = yield* now
        const rows = yield* sql<{ id: string; device: string | null; createdAt: number; expiresAt: number }>`
          SELECT id, device, created_at, expires_at FROM sessions
          WHERE person_id = ${personId} AND expires_at > ${t} ORDER BY created_at DESC, id DESC`
        return rows.map((r): SessionInfo => ({ ...r, id: r.id as SessionId, current: r.id === currentId }))
      }, Effect.orDie)

      const revokeSession = Effect.fn("AuthService.revokeSession")(function* (
        personId: PersonId,
        sessionId: SessionId,
      ) {
        const rows = yield* sql<{ tokenHash: string }>`
          DELETE FROM sessions WHERE id = ${sessionId} AND person_id = ${personId} RETURNING token_hash`.pipe(
          Effect.orDie,
        )
        if (rows.length === 0) return yield* new NotFound({ what: "session", id: sessionId })
        yield* wake(rows)
      })

      const revokeOtherSessions = Effect.fn("AuthService.revokeOtherSessions")(function* (
        personId: PersonId,
        currentId: SessionId,
      ) {
        yield* wake(
          yield* sql<{ tokenHash: string }>`
            DELETE FROM sessions WHERE person_id = ${personId} AND id <> ${currentId} RETURNING token_hash`,
        )
      }, Effect.orDie)

      const endSessions = Effect.fn("AuthService.endSessions")(function* (personId: PersonId) {
        yield* wake(
          yield* sql<{ tokenHash: string }>`DELETE FROM sessions WHERE person_id = ${personId} RETURNING token_hash`,
        )
      }, Effect.orDie)

      const checkPassword = Effect.fn("AuthService.checkPassword")(function* (personId: PersonId, password: string) {
        const [row] = yield* sql<{
          passwordHash: string
        }>`SELECT password_hash FROM people WHERE id = ${personId}`.pipe(Effect.orDie)
        if (!row || !(yield* verify(password, row.passwordHash))) return yield* new Unauthenticated({})
        return { personId, passwordHash: row.passwordHash }
      })

      const changePassword = Effect.fn("AuthService.changePassword")(function* (
        personId: PersonId,
        currentId: SessionId,
        current: string,
        next: string,
      ) {
        yield* checkPassword(personId, current).pipe(
          Effect.catchTag("Unauthenticated", () => new Invalid({ message: "Wrong password" })),
        )
        const newHash = yield* hash(next)
        const gone = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`UPDATE people SET password_hash = ${newHash} WHERE id = ${personId}`
              return yield* sql<{ tokenHash: string }>`
                DELETE FROM sessions WHERE person_id = ${personId} AND id <> ${currentId} RETURNING token_hash`
            }),
          )
          .pipe(Effect.orDie)
        yield* wake(gone)
      })

      const resetPassword = Effect.fn("AuthService.resetPassword")(
        function* (email: string, next: string, alongside: Effect.Effect<void, Refused>) {
          const passwordHash = yield* hash(next)
          const { personId, gone } = yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* alongside
              const [row] = yield* sql<{ id: PersonId }>`
                UPDATE people SET password_hash = ${passwordHash} WHERE email = ${normalEmail(email)} RETURNING id`
              if (!row) return yield* new Unauthenticated({})
              const gone = yield* sql<{ tokenHash: string }>`
                DELETE FROM sessions WHERE person_id = ${row.id} RETURNING token_hash`
              return { personId: row.id, gone }
            }),
          )
          yield* wake(gone)
          return { personId, passwordHash }
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      return AuthService.of({
        createAccount,
        verifyPassword,
        startSession,
        resetPassword,
        signUp,
        signIn,
        signOut,
        authenticate,
        issueTicket,
        redeemTicket,
        sessionEnded,
        sessions,
        revokeSession,
        revokeOtherSessions,
        endSessions,
        checkPassword,
        closeSockets: (hashes) => wake(hashes.map((tokenHash) => ({ tokenHash }))),
        changePassword,
      })
    }),
  )
}
