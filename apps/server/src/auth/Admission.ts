import {
  emailDomainAllowed,
  FAILURES,
  type GroupId,
  type GroupMember,
  type PersonId,
  type ResetPasswordRequest,
  type SessionResponse,
  type SignInRequest,
  type SignUpRequest,
  type Unauthenticated,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { GroupService } from "../groups/GroupService.ts"
import { Policies } from "../policies/Policies.ts"
import { BanSecret, isEmailBanned } from "../reports/bans.ts"
import { banOf } from "../reports/rows.ts"
import { WordFilter } from "../safety/WordFilter.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { AuthService, normalEmail, Refused, type Taken } from "./AuthService.ts"
import { EmailCodes } from "./EmailCodes.ts"

type Session = typeof SessionResponse.Type
/** Runs in the new account's transaction: uses up what let it in and answers the membership it made. */
type Way = (personId: PersonId) => Effect.Effect<GroupMember | null, Refused>

/** The invite works, but to another Group: only for who is in the company already. */
const colleaguesOnly = new Refused({
  field: "inviteCode",
  message: "This invite is only for people in the company. Ask an admin for an invite link.",
})
/** Doesn't say why: whoever types somebody else's email would learn that they were banned. */
const emailRefused = new Refused({ field: "email", message: "This email can't be used to sign up here." })
const NOT_IN_WORKSPACE = "You're not in this workspace. Ask an admin for an invite link."
const badInvite = new Refused({ field: "inviteCode", message: "This invite doesn't work. Ask for a new one." })
const badEmailCode = new Refused({
  field: "emailCode",
  message: "That code is wrong or has expired. Ask for a new one.",
})
const badSetupCode = new Refused({ field: "setupCode", message: "That setup code is wrong or was already used." })
const notSetUp = new Refused({
  field: "setupCode",
  message: "This workspace isn't set up yet. Enter its setup code.",
})

const mustAgree = new Refused({
  message: "To make an account here, agree to the Terms and Community Rules. If you don't see them, update Nawah.",
})
const policiesChanged = new Refused({ message: "This server's Terms changed. Read them again, then agree." })

/**
 * Who gets in (specs/server-owner/SPEC.md §3, §4 and §6): decides, then has `AuthService` make the account or the
 * session. Every way in from outside goes through here; `AuthService`'s own `signUp` and `signIn` check no rule.
 */
export class Admission extends Context.Service<
  Admission,
  {
    /** The account, what let it in (invite, email code, setup code) and its membership are one transaction. */
    signUp(req: typeof SignUpRequest.Type, device?: string | null): Effect.Effect<Session, Taken | Refused>
    /** Refused only once the password is right, so it tells a stranger nothing about the account. */
    signIn(req: typeof SignInRequest.Type, device?: string | null): Effect.Effect<Session, Unauthenticated | Refused>
    /**
     * Sets the password and signs out every session. Someone outside the workspace keeps the new password but gets
     * no session, so a later invite lets them back in.
     */
    resetPassword(
      req: typeof ResetPasswordRequest.Type,
      device?: string | null,
    ): Effect.Effect<Session, Unauthenticated | Refused>
  }
>()("@nawah/server/auth/Admission") {
  static readonly layer = Layer.effect(
    Admission,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const auth = yield* AuthService
      const groups = yield* GroupService
      const space = yield* Workspace
      const codes = yield* EmailCodes
      const filter = yield* WordFilter
      const policies = yield* Policies
      const { rules, serverName } = yield* OwnerSettingsRef
      const workspace = rules.mode === "workspace"

      const banSecret = yield* BanSecret

      /** Once their password or email code was right: a banned person hears why, and gets no further. */
      const refuseBanned = Effect.fnUntraced(function* (personId: PersonId) {
        const ban = yield* banOf(personId).pipe(Effect.provideService(SqlClient.SqlClient, sql))
        if (ban)
          return yield* new Refused({
            message: `Your account is banned from this server. ${ban.reason ?? "It broke the server's rules."}`,
            ban,
          })
      })

      const rightSetupCode = (code: string | undefined) =>
        code === undefined ? Effect.succeed(false) : space.checkSetupCode(code)

      /** In a transaction: this person owns the server, and a workspace gets its Group. A lost race rolls back. */
      const claim = Effect.fnUntraced(function* (personId: PersonId) {
        const home = workspace ? yield* groups.createHome(personId, serverName?.slice(0, 80) ?? "Workspace") : null
        if (!(yield* space.claim(personId, home))) return yield* badSetupCode
      })

      /** Fails with why the invite can't be used; a workspace takes only invites to its own Group. */
      const checkInvite = Effect.fnUntraced(function* (code: string, home: GroupId | null) {
        const { group } = yield* groups.previewInvite(code).pipe(
          Effect.catchTags({
            NotFound: () => badInvite,
            Invalid: (e) => new Refused({ field: "inviteCode", message: e.message }),
          }),
        )
        if (home !== null && group.id !== home) return yield* colleaguesOnly
      })

      /** In a transaction. */
      const admit = (personId: PersonId, by: Parameters<typeof groups.admit>[1]) =>
        groups
          .admit(personId, by)
          .pipe(
            Effect.mapError((e) =>
              e._tag === "NotFound" ? badInvite : new Refused({ field: "inviteCode", message: e.message }),
            ),
          )

      const spendEmailCode = (...args: Parameters<typeof codes.spend>) =>
        Effect.flatMap(codes.spend(...args), (ok) => (ok ? Effect.void : badEmailCode))

      /** What lets this sign-up in, as the work to do beside the new account; the first rule that holds decides. */
      const wayIn = Effect.fnUntraced(function* (req: typeof SignUpRequest.Type): Effect.fn.Return<Way, Refused> {
        const { inviteCode, emailCode, setupCode } = req
        const email = normalEmail(req.email)

        if (yield* rightSetupCode(setupCode)) return (id) => Effect.as(claim(id), null)
        const home = yield* space.homeGroupId
        if (workspace && home === null) return yield* setupCode === undefined ? notSetUp : badSetupCode
        /** A workspace's own Group, for someone who comes in without an invite. */
        const joinHome: Way = (id) => (home === null ? Effect.succeed(null) : admit(id, { groupId: home }))

        // When no later rule holds, the refusal is about the first code that was wrong.
        let wrongCode = setupCode === undefined ? null : badSetupCode
        const refuse = (otherwise: Refused) => Effect.fail(wrongCode ?? otherwise)

        if (rules.signUp === "closed")
          return yield* refuse(
            new Refused({
              field: inviteCode === undefined ? "email" : "inviteCode",
              message: "This server isn't taking new accounts.",
            }),
          )
        if (inviteCode !== undefined) {
          const checked = yield* Effect.result(checkInvite(inviteCode, home))
          if (checked._tag === "Success") return (id) => admit(id, { code: inviteCode })
          wrongCode ??= checked.failure
        }
        if (rules.emailDomains.length === 0)
          return rules.signUp === "open"
            ? joinHome
            : yield* refuse(new Refused({ field: "inviteCode", message: "You need an invite link to sign up here." }))
        if (!emailDomainAllowed(email, rules.emailDomains))
          return yield* refuse(
            new Refused({
              field: "email",
              message: `Use an email at ${rules.emailDomains.join(" or ")}, or an invite link.`,
            }),
          )
        if (emailCode === undefined)
          return yield* refuse(new Refused({ field: "emailCode", message: "Enter the code we sent to your email." }))
        if (!(yield* codes.check(email, "sign-up", emailCode))) return yield* refuse(badEmailCode)
        // `bob+2@` lands in `bob@`'s mailbox: whoever was removed or banned doesn't come back as a new account. Asked
        // only once the code is right, so it tells nobody else that the account exists.
        if (home !== null) {
          const [removed] = yield* sql`
            SELECT 1 FROM people p WHERE regexp_replace(p.email, '\\+[^@]*@', '@') = regexp_replace(${email}::text, '\\+[^@]*@', '@')
              AND NOT ${space.isMember(sql`p.id`)} LIMIT 1`.pipe(Effect.orDie)
          if (removed) return yield* new Refused({ field: "email", message: NOT_IN_WORKSPACE })
        }
        return (id) => Effect.andThen(spendEmailCode(email, "sign-up", emailCode), joinHome(id))
      })

      const signUp = Effect.fn("Admission.signUp")(function* (
        req: typeof SignUpRequest.Type,
        device: string | null = null,
      ) {
        // The order every way in keeps: the policies, whether they may come in at all, then the words of their name.
        // No field is named: an older app can't read one it doesn't know, and would lose the sentence with it.
        if (policies.version !== null && req.agreed?.version !== policies.version)
          return yield* req.agreed === undefined ? mustAgree : policiesChanged
        const way = yield* wayIn(req)
        if (
          yield* isEmailBanned(req.email).pipe(
            Effect.provideService(SqlClient.SqlClient, sql),
            Effect.provideService(BanSecret, banSecret),
          )
        )
          return yield* emailRefused
        for (const field of ["displayName", "handle"] as const)
          if (yield* filter.breaks([req[field]]))
            return yield* new Refused({ field, message: FAILURES["against-rules"] })
        const { joined, ...who } = yield* auth.createAccount(req, (id) => Effect.andThen(policies.record(id), way(id)))
        if (joined) yield* groups.announceJoin(joined)
        // Only a password change since the account was made refuses the session.
        return yield* auth.startSession(who, device).pipe(Effect.catchTag("Unauthenticated", Effect.die))
      })

      /** Someone outside the workspace whose password was right: a valid invite joins them. */
      const comeBack = Effect.fnUntraced(function* (personId: PersonId, inviteCode: string | undefined) {
        const home = yield* space.homeGroupId
        if (home === null) return yield* notSetUp
        if (inviteCode === undefined) return yield* new Refused({ message: NOT_IN_WORKSPACE })
        const badInviteHere = new Refused({ field: "inviteCode", message: NOT_IN_WORKSPACE })
        yield* checkInvite(inviteCode, home).pipe(Effect.mapError(() => badInviteHere))
        const joined = yield* sql.withTransaction(groups.admit(personId, { code: inviteCode })).pipe(
          Effect.catchTags({
            // Banned.
            Forbidden: (e) => new Refused({ field: "inviteCode", message: e.message }),
            NotFound: () => badInviteHere,
            Invalid: () => badInviteHere,
            // Another sign-in with the invite was first.
            Conflict: () => Effect.succeed(null),
            SqlError: Effect.die,
          }),
        )
        if (joined) yield* groups.announceJoin(joined)
      })

      const signIn = Effect.fn("Admission.signIn")(function* (
        req: typeof SignInRequest.Type,
        device: string | null = null,
      ) {
        const who = yield* auth.verifyPassword(req.email, req.password)
        yield* refuseBanned(who.personId)
        if (yield* rightSetupCode(req.setupCode))
          yield* sql.withTransaction(claim(who.personId)).pipe(Effect.catchTag("SqlError", Effect.die))
        else if (!(yield* space.allowed(who.personId))) yield* comeBack(who.personId, req.inviteCode)
        return yield* auth.startSession(who, device)
      })

      const resetPassword = Effect.fn("Admission.resetPassword")(function* (
        req: typeof ResetPasswordRequest.Type,
        device: string | null = null,
      ) {
        const email = normalEmail(req.email)
        if (!(yield* codes.check(email, "reset", req.code))) return yield* badEmailCode
        const who = yield* auth.resetPassword(email, req.password, spendEmailCode(email, "reset", req.code))
        yield* refuseBanned(who.personId)
        if (!(yield* space.allowed(who.personId))) return yield* new Refused({ message: NOT_IN_WORKSPACE })
        return yield* auth.startSession(who, device)
      })

      return Admission.of({ signUp, signIn, resetPassword })
    }),
  )
}
