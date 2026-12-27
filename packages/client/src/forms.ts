// Form input rules shared by web and phone: what a field keeps as you type, and when it is valid.
import { tClient } from "./messages.ts"
import {
  DisplayName,
  Email,
  Handle,
  normalizeHandle,
  Password,
  type Answers,
  type ModelSelection,
  type Question,
  type RuntimeMode,
  type T3Model,
} from "@nawah/contracts"
import { Schema } from "effect"
import type { SignUp, SignUpField } from "./NawahClient.ts"

/** A room name as typed: any language, no control characters, single spaces, no leading space, at most 40. */
export const roomNameInput = (value: string) =>
  value.replace(/\s+/g, " ").replace(/\p{C}/gu, "").trimStart().slice(0, 40)

/** Valid once trimmed: send `name.trim()`. */
export const isRoomName = (name: string) => /^[^\p{C}\s](?:[^\p{C}]{0,38}[^\p{C}\s])?$/u.test(name.trim())

/** A handle (a Bot's or my own) as typed: capitals are fine (handles are case-insensitive) and become lowercase; only letters, digits and _, at most 30. */
export const botHandleInput = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 30)

/** Handles are unique across people and Bots and share this shape. */
export const isBotHandle = (handle: string) => /^[a-z0-9_]{3,30}$/.test(handle)

/** The sign-up form as typed. */
export interface SignUpForm {
  readonly email: string
  readonly password: string
  readonly handle: string
  readonly displayName: string
}

/** What to send: trimmed, the handle lowercase, a blank handle left out (the server picks one). */
export const signUpRequest = (f: SignUpForm): SignUp => {
  const handle = normalizeHandle(f.handle)
  return {
    email: f.email.trim(),
    password: f.password,
    displayName: f.displayName.trim(),
    ...(handle ? { handle } : {}),
  }
}

const ok = (schema: Schema.Codec<unknown>, value: unknown) => Schema.decodeUnknownOption(schema)(value)._tag === "Some"

/** One clear line per wrong field, the same rules the server checks; empty when the form can be sent. */
export const signUpErrors = (f: SignUpForm): Partial<Record<SignUpField, string>> => {
  const r = signUpRequest(f)
  const out: Partial<Record<SignUpField, string>> = {}
  if (r.email === "") out.email = tClient("auth.err.emailEmpty")
  else if (!ok(Email as Schema.Codec<unknown>, r.email)) out.email = tClient("auth.err.email")
  if (r.password === "") out.password = tClient("auth.err.passwordEmptyNew")
  else if (r.password.length < 8) out.password = tClient("auth.err.passwordShort", { n: String(8 - r.password.length) })
  else if (!ok(Password as Schema.Codec<unknown>, r.password)) out.password = tClient("auth.err.passwordLong")
  if (r.handle !== undefined && !ok(Handle as Schema.Codec<unknown>, r.handle)) {
    out.handle = r.handle.length < 3 ? tClient("auth.err.handleShort") : tClient("auth.err.handleChars")
  }
  if (!ok(DisplayName as Schema.Codec<unknown>, r.displayName)) out.displayName = tClient("auth.err.name")
  return out
}

/** Sign-in fields: a missing email or password says which. */
export const signInErrors = (f: { readonly email: string; readonly password: string }) => {
  const out: Partial<Record<"email" | "password", string>> = {}
  if (f.email.trim() === "") out.email = tClient("auth.err.emailEmpty")
  else if (!ok(Email as Schema.Codec<unknown>, f.email.trim())) out.email = tClient("auth.err.email")
  if (f.password === "") out.password = tClient("auth.err.passwordEmpty")
  return out
}

export const RUNTIME_MODES: ReadonlyArray<RuntimeMode> = [
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access",
]
export const DEFAULT_RUNTIME_MODE: RuntimeMode = "auto"

/** A model's value in a picker; "" is the project's default. */
export const modelKey = (m: ModelSelection | null) => (m ? `${m.instanceId}/${m.model}` : "")

/** The provider that has no Auto mode when an Auto Bot picks it (it then runs with full access), else null. An empty list allows every mode. */
export const noAutoProvider = (mode: RuntimeMode, picked: T3Model | undefined) =>
  mode === "auto" && picked && picked.runtimeModes.length > 0 && !picked.runtimeModes.includes("auto")
    ? picked.provider
    : null

/** An Auto Bot on the project's default model, on a machine where some provider has no Auto: it may run with full access. */
export const projectDefaultMayLackAuto = (
  mode: RuntimeMode,
  model: ModelSelection | null,
  models: ReadonlyArray<T3Model>,
) =>
  mode === "auto" && model === null && models.some((m) => m.runtimeModes.length > 0 && !m.runtimeModes.includes("auto"))

/** The owner's unsent answers, per question id: options picked and free text. */
export type AnswerDraft = Readonly<
  Record<string, { readonly picked: ReadonlyArray<string>; readonly custom: string } | undefined>
>

/** The answers to send, or null while a question has none. Free text wins over a single pick. */
export const answersOf = (questions: ReadonlyArray<Question>, draft: AnswerDraft | undefined): Answers | null => {
  const out: Record<string, string | ReadonlyArray<string>> = {}
  for (const q of questions) {
    const d = draft?.[q.id]
    const custom = d?.custom.trim() ?? ""
    const picked = d?.picked ?? []
    const answer = q.multiSelect ? [...picked, ...(custom ? [custom] : [])] : custom || picked[0]
    if (answer === undefined || answer.length === 0) return null
    out[q.id] = answer
  }
  return out
}

/** A click on an option: picks it for a single question (dropping free text), toggles it for a multiSelect. */
export const pickAnswer = (q: Question, d: AnswerDraft[string], value: string) => {
  const picked = d?.picked ?? []
  if (!q.multiSelect) return { picked: [value], custom: "" }
  return {
    picked: picked.includes(value) ? picked.filter((v) => v !== value) : [...picked, value],
    custom: d?.custom ?? "",
  }
}

/** Typing free text: a single question takes one answer, so it drops the picked option. */
export const typeAnswer = (q: Question, d: AnswerDraft[string], text: string) => ({
  picked: q.multiSelect ? (d?.picked ?? []) : [],
  custom: text,
})
