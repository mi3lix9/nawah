// Why signing in, signing up or joining failed, in the app's language and with what to do about it. The server writes
// its refusals in English and sends no code, so they are known by their text; one this app doesn't know keeps the
// server's words in English and becomes a plain sentence about its field in Arabic.
import { FAILURES, type InviteEnd, type MyDecision } from "@nawah/contracts"
import { locale } from "@nawah/ui/i18n"
import { type AuthCode, AuthFailed, type SignUpField } from "./NawahClient.ts"
import { type clientEn, tClient } from "./messages.ts"
import { tReport } from "./reportWords.ts"

type Key = keyof typeof clientEn

const KNOWN: Readonly<Record<string, readonly [Key, AuthCode?]>> = {
  "Enter a valid email, like name@example.com.": ["auth.err.email"],
  "Use a password of 8 to 200 characters.": ["auth.err.passwordRule"],
  "Use a handle of 3 to 30 letters, digits or _.": ["auth.err.handleRule"],
  "Enter a display name of up to 60 characters.": ["auth.err.name"],
  "Enter the six digits from the email.": ["auth.err.emailCode"],
  "Enter the code we sent to your email.": ["auth.err.emailCode"],
  "That code is wrong or has expired. Ask for a new one.": ["auth.err.emailCodeWrong"],
  "Too many codes asked for. Try again in an hour.": ["auth.err.tooManyCodes"],
  "This server can't send email. Ask its owner for help.": ["auth.err.noEmail"],
  "That setup code is too long.": ["auth.err.setupWrong"],
  "That setup code is wrong or was already used.": ["auth.err.setupWrong"],
  "This workspace isn't set up yet. Enter its setup code.": ["auth.err.notSetUp"],
  "This server isn't taking new accounts.": ["auth.err.closed"],
  "You need an invite link to sign up here.": ["auth.err.inviteNeeded"],
  "This invite doesn't work. Ask for a new one.": ["join.dead"],
  "This invite has expired": ["join.expired"],
  "This invite has been used up": ["join.used"],
  "This invite was stopped": ["join.stopped"],
  "This invite doesn't work any more": ["join.dead"],
  "You're banned from this Group": ["join.banned"],
  "This invite is only for people in the company. Ask an admin for an invite link.": ["auth.err.colleaguesOnly"],
  "You're not in this workspace. Ask an admin for an invite link.": ["auth.err.outside", "needs-invite"],
  "That email already has an account. Sign in instead.": ["auth.err.emailTaken", "email-taken"],
  "That handle is taken. Try another.": ["auth.err.handleTaken", "handle-taken"],
  "Wrong email or password": ["auth.err.wrong", "wrong-password"],
  "Your password changed again. Sign in.": ["auth.err.changedAgain"],
  "To make an account here, agree to the Terms and Community Rules. If you don't see them, update Nawah.": [
    "auth.err.agree",
    "policies-changed",
  ],
  "This server's Terms changed. Read them again, then agree.": ["auth.err.policiesChanged", "policies-changed"],
  "Invalid sign-up details": ["auth.err.details"],
  "This email can't be used to sign up here.": ["auth.err.emailRefused"],
  "Enter your password.": ["auth.err.passwordEmpty"],
  "Too many tries. Wait a few minutes, then try again.": ["auth.err.tooManyTries"],
  "Choose a new owner for your Groups and Channels first": ["auth.err.needsOwner", "needs-owner"],
  [FAILURES["against-rules"]]: ["auth.err.againstRules"],
  [FAILURES["appeal-over"]]: ["auth.err.appealOver"],
  "Write why the decision is wrong.": ["auth.err.appealEmpty"],
  "Missing session": ["fail.session"],
  "Invalid or expired session": ["fail.session"],
}

/** What to say about a field when the server's sentence is a new one. */
const ABOUT: Readonly<Record<SignUpField, Key>> = {
  email: "auth.err.email",
  password: "auth.err.passwordRule",
  handle: "auth.err.handleRule",
  displayName: "auth.err.name",
  inviteCode: "join.dead",
  emailCode: "auth.err.emailCodeWrong",
  setupCode: "auth.err.setupWrong",
}

/** "Use an email at a.com or b.sa, or an invite link." */
const DOMAINS = /^Use an email at (.+), or an invite link\.$/

/** Whether these words of the server have their own here. For the test that reads the server's source. */
export const knowsAuthWords = (message: string) => Object.hasOwn(KNOWN, message) || DOMAINS.test(message)

export const authWords = (message: string | null, field?: SignUpField): string => {
  if (message !== null && Object.hasOwn(KNOWN, message)) return tClient(KNOWN[message]![0])
  const domains = message === null ? null : DOMAINS.exec(message)
  if (domains) {
    const names = domains[1]!.split(" or ").map((d) => `\u2068@${d}\u2069`)
    return tClient("auth.err.emailDomain", { domains: names.join(locale() === "ar" ? "، " : ", ") })
  }
  if (message !== null && locale() === "en") return message
  return tClient(field ? ABOUT[field] : "auth.err.server")
}

/** The failure an auth call ends with. `message`: the server's own sentence, null when it sent none. */
export const authFailed = (o: {
  readonly message: string | null
  readonly status: number
  readonly field?: SignUpField | undefined
  readonly ban?: MyDecision | undefined
}): AuthFailed => {
  const message = o.message ?? (o.status === 401 ? "Wrong email or password" : null)
  const code = message !== null && Object.hasOwn(KNOWN, message) ? KNOWN[message]![1] : undefined
  return new AuthFailed({
    message: o.ban ? tReport("report.bannedTitle") : authWords(message, o.field),
    ...(o.ban ? { ban: o.ban } : {}),
    ...(o.field ? { field: o.field } : {}),
    ...(code ? { code } : {}),
  })
}

/** Why an invite can't be used; `other`: it may still work (no connection, say), and the message has the words. */
export type InviteProblem = InviteEnd | "banned" | "other"
const ENDS: Readonly<Record<string, InviteEnd>> = {
  "This invite has expired": "ended",
  "This invite has been used up": "used-up",
  "This invite was stopped": "stopped",
  "This invite doesn't work any more": "unknown",
}
export const inviteProblem = (e: { readonly _tag?: string; readonly message: string }): InviteProblem =>
  Object.hasOwn(ENDS, e.message)
    ? ENDS[e.message]!
    : e._tag === "NotFound"
      ? "unknown"
      : e._tag === "Forbidden"
        ? "banned"
        : "other"

/** One sentence for a dead invite, under the field it was pasted in. */
export const inviteEndWords = (why: InviteEnd): string =>
  tClient(
    ({ unknown: "join.dead", ended: "join.expired", "used-up": "join.used", stopped: "join.stopped" } as const)[why],
  )
