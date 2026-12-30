// The signed-out screens' rules (specs/server-owner §3, §4, §6): which screen comes first and which steps sign-up
// takes on this server, and what each step needs before the next.
import { emailDomainAllowed, type ServerInfo } from "@nawah/contracts"
import type { SignIn, SignUp, SignUpField } from "./NawahClient.ts"
import { inviteOf } from "./invites.ts"
import { botHandleInput, isBotHandle, signInErrors, signUpErrors, type SignUpForm, signUpRequest } from "./forms.ts"
import { tClient } from "./messages.ts"

export type SignUpStep = "setup" | "invite" | "workEmail" | "code" | "account" | "profile" | "last"
export type AuthErrors = Partial<Record<SignUpField, string>>

export interface AuthForm extends SignUpForm {
  /** An invite link or code, as typed. */
  readonly inviteCode: string
  readonly setupCode: string
  readonly emailCode: string
  /** They ticked "I am 16 or older", under the line about the policies. */
  readonly oldEnough: boolean
}

/** What the person chose where the server gives a choice. */
export interface AuthChoice {
  /** Prove a work email instead of using an invite. Null: whichever the server puts first. */
  readonly by: "invite" | "email" | null
  /** An open server that needs an owner: this person isn't it. */
  readonly notOwner: boolean
  /** They come from an invite that works: it is their way in, so nothing else is asked for. */
  readonly invited: boolean
}

/** The server waits for its owner, and this person may be it. In a workspace nobody else gets in before. */
export const settingUp = (info: ServerInfo, notOwner: boolean): boolean =>
  info.needsSetup && (info.rules.mode === "workspace" || !notOwner)

/** A work email is a way in here: the owner allows some domains and the server can send the code. */
export const emailIsWayIn = (info: ServerInfo): boolean =>
  info.rules.signUp !== "closed" && info.rules.email && info.rules.emailDomains.length > 0

/** The first screen for someone who never signed in here. `invited`: they opened an invite link. */
export const firstScreen = (info: ServerInfo, invited: boolean): "welcome" | "invite" | "sign-up" | "sign-in" =>
  info.needsSetup
    ? "sign-up"
    : info.rules.signUp === "closed"
      ? "sign-in"
      : invited
        ? "invite"
        : info.rules.mode === "workspace"
          ? "sign-up"
          : "welcome"

/** Whether new accounts can be made at all (the setup code works even when sign-up is closed). */
export const canSignUp = (info: ServerInfo, notOwner: boolean): boolean =>
  settingUp(info, notOwner) || info.rules.signUp !== "closed"

/**
 * The steps of sign-up, in order. `account` is the one door: an email and password that exist sign in there, and only
 * new ones go on to `profile`. After an emailed code the email is known, so the name and password share a `last` step.
 */
export const signUpSteps = (info: ServerInfo, choice: AuthChoice): ReadonlyArray<SignUpStep> => {
  if (settingUp(info, choice.notOwner)) return ["setup", "account", "profile"]
  if (choice.invited) return ["account", "profile"]
  const email = emailIsWayIn(info)
  const first = info.rules.signUp === "invite" ? "invite" : "email"
  if (email && (choice.by ?? first) === "email") return ["workEmail", "code", "last"]
  if (info.rules.signUp === "invite" || (email && choice.by === "invite")) return ["invite", "account", "profile"]
  return ["account", "profile"]
}

/** The fields a step shows, in screen order. */
export const STEP_FIELDS: Readonly<Record<SignUpStep, ReadonlyArray<SignUpField>>> = {
  setup: ["setupCode"],
  invite: ["inviteCode"],
  workEmail: ["email"],
  code: ["emailCode"],
  account: ["email", "password"],
  profile: ["displayName", "handle"],
  last: ["displayName", "password"],
}

/** The Group code in what someone pasted: a full `…/join/<code>` link or the code itself; null when it is neither. */
export const inviteCodeOf = (typed: string): string | null => {
  const invite = inviteOf(typed)
  return invite?.kind === "group" ? invite.code : null
}

/** "@acme.com, @acme.sa", each kept left to right inside Arabic. */
export const domainsWords = (info: ServerInfo): string =>
  info.rules.emailDomains.map((d) => `\u2068@${d}\u2069`).join(", ")
const isEmailCode = (code: string) => /^\d{6}$/.test(code)
const emailCodeError = (code: string) => (isEmailCode(code) ? {} : { emailCode: tClient("auth.err.emailCode") })

/** Six digits as typed or pasted, Arabic digits included. */
export const emailCodeInput = (value: string): string =>
  value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/\D/g, "")
    .slice(0, 6)

/** What is wrong with one step's fields; empty when the next may open. */
export const stepErrors = (info: ServerInfo, step: SignUpStep, f: AuthForm): AuthErrors => {
  switch (step) {
    case "setup":
      return f.setupCode.trim() === "" ? { setupCode: tClient("auth.err.setupCode") } : {}
    case "invite":
      return f.inviteCode.trim() === ""
        ? { inviteCode: tClient("auth.err.inviteEmpty") }
        : inviteCodeOf(f.inviteCode) === null
          ? { inviteCode: tClient("auth.err.invite") }
          : {}
    case "workEmail": {
      const { email } = signUpErrors(f)
      if (email) return { email }
      return emailDomainAllowed(f.email, info.rules.emailDomains)
        ? {}
        : { email: tClient("auth.err.emailDomain", { domains: domainsWords(info) }) }
    }
    case "code":
      return emailCodeError(f.emailCode)
    case "account":
    case "profile":
    case "last": {
      const all = signUpErrors(f)
      return Object.fromEntries(STEP_FIELDS[step].flatMap((k) => (all[k] ? [[k, all[k]]] : [])))
    }
  }
}

/** The step to show for the errors: the first with one of their fields; null when no step has it. */
export const stepOfErrors = (steps: ReadonlyArray<SignUpStep>, errors: AuthErrors): SignUpStep | null =>
  steps.find((s) => STEP_FIELDS[s].some((k) => errors[k] !== undefined)) ?? null

/** The server has policies, and the box under them isn't ticked yet. */
export const mustTick = (info: ServerInfo, f: AuthForm): boolean => info.policiesVersion !== null && !f.oldEnough

/** What sign-up sends: the account, and the one proof its steps asked for (or the invite that skipped them). */
export const signUpWith = (
  info: ServerInfo,
  steps: ReadonlyArray<SignUpStep>,
  invited: boolean,
  f: AuthForm,
): SignUp => {
  const invite = inviteCodeOf(f.inviteCode)
  return {
    ...signUpRequest(f),
    ...(steps.includes("setup") ? { setupCode: f.setupCode.trim() } : {}),
    ...((invited || steps.includes("invite")) && invite ? { inviteCode: invite } : {}),
    ...(steps.includes("code") ? { emailCode: f.emailCode } : {}),
    // The page sends it only once the box is ticked (`mustTick`).
    ...(info.policiesVersion !== null && f.oldEnough
      ? { agreed: { version: info.policiesVersion, oldEnough: true as const } }
      : {}),
  }
}

/** What sign-in sends: the setup code while setting up; in a workspace also an invite, which lets someone (back) in. */
export const signInWith = (info: ServerInfo, notOwner: boolean, f: AuthForm): SignIn => {
  const invite = inviteCodeOf(f.inviteCode)
  return {
    email: f.email.trim(),
    password: f.password,
    ...(settingUp(info, notOwner)
      ? { setupCode: f.setupCode.trim() }
      : info.rules.mode === "workspace" && invite
        ? { inviteCode: invite }
        : {}),
  }
}

/** Sign-in's fields. `invite`: the invite field shows, because the server refused someone who isn't in the workspace. */
export const signInFormErrors = (info: ServerInfo, notOwner: boolean, invite: boolean, f: AuthForm): AuthErrors => ({
  ...signInErrors(f),
  ...(settingUp(info, notOwner) ? stepErrors(info, "setup", f) : invite ? stepErrors(info, "invite", f) : {}),
})

/** Handles to offer when one is taken, made from it and the person's name: "sami" → sami_n, sami_nasser, sami_2. */
export const handleIdeas = (taken: string, displayName: string): ReadonlyArray<string> => {
  const base = botHandleInput(taken)
  const last = botHandleInput(displayName.trim().split(/\s+/).slice(1).at(-1) ?? "")
  const ideas = [...(last ? [`${base}_${last[0]}`, `${base}_${last}`] : []), `${base}_2`, `the_${base}`]
  return [...new Set(ideas)].filter((h) => h !== base && isBotHandle(h)).slice(0, 2)
}

/** A new password with the emailed code. */
export const resetErrors = (f: AuthForm): AuthErrors => {
  const { password } = signUpErrors(f)
  return { ...emailCodeError(f.emailCode), ...(password ? { password } : {}) }
}
/** The address to send a code to. */
export const emailErrors = (f: AuthForm): AuthErrors => {
  const { email } = signUpErrors(f)
  return email ? { email } : {}
}

/** How long before another code can be asked for: the server sends at most 5 an hour to one address. */
export const RESEND_MS = 60_000
