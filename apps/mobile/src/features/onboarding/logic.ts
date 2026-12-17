// Onboarding rules: story stepping, which sign-up step holds a field, and per-field errors. No React here.
import type { SignUpField } from "@nawah/client"

export type FieldErrors = Partial<Record<SignUpField, string>>

/** Fields in the order the screens show them: step 1 email, password; step 2 name, handle. */
export const FIELD_ORDER: ReadonlyArray<SignUpField> = ["email", "password", "displayName", "handle"]

/** A tap on the story: the start third goes back, the rest goes on. `x` is from the physical left. */
export const storyTap = (x: number, width: number, rtl: boolean): -1 | 1 =>
  (rtl ? x > (width * 2) / 3 : x < width / 3) ? -1 : 1

/** The slide after a step, held inside the story (it stops at the last slide). */
export const storyStep = (index: number, delta: number, count: number) =>
  Math.min(count - 1, Math.max(0, index + delta))

/** Only a new account gets the celebration, and not under reduce motion. */
export const celebrates = (mode: "sign-in" | "sign-up", reduceMotion: boolean) => mode === "sign-up" && !reduceMotion

/** The sign-up step that holds a field. */
export const stepOf = (field: SignUpField): 1 | 2 => (field === "email" || field === "password" ? 1 : 2)

/** The first wrong field on screen, to focus. */
export const firstBad = (errors: FieldErrors): SignUpField | null =>
  FIELD_ORDER.find((k) => errors[k] !== undefined) ?? null

/** Only the errors for `fields`. */
export const pick = (errors: FieldErrors, fields: ReadonlyArray<SignUpField>): FieldErrors =>
  Object.fromEntries(fields.flatMap((k) => (errors[k] === undefined ? [] : [[k, errors[k]]])))

/** Sign in or up was refused; `fields` holds the lines to show under each field, empty when none was named. */
export class AuthError extends Error {
  constructor(
    readonly fields: FieldErrors,
    message = Object.values(fields).join(" "),
  ) {
    super(message)
  }
}

/** The server's refusal, under the field it named. */
export const fromAuthFailed = (e: { readonly message: string; readonly field?: SignUpField | undefined }) =>
  new AuthError(e.field ? { [e.field]: e.message } : {}, e.message)

/** What the form shows for a failure: lines under fields, or one general line. */
export const formErrors = (e: unknown): { readonly fields: FieldErrors; readonly general: string | null } =>
  e instanceof AuthError && firstBad(e.fields) !== null
    ? { fields: e.fields, general: null }
    : { fields: {}, general: e instanceof Error ? e.message : String(e) }

/** What Back does: during the celebration the account exists, so it goes on into the app; else a step back. */
export const backAction = (celebrating: boolean, stage: string, step: 1 | 2): "app" | "step1" | "welcome" =>
  celebrating ? "app" : stage === "sign-up" && step === 2 ? "step1" : "welcome"
