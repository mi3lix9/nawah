// Form input rules shared by web and phone: what a field keeps as you type, and when it is valid.
import { tClient } from "./messages.ts"
import type { Answers, ModelSelection, Question, RuntimeMode, T3Model } from "@nawah/contracts"

/** A room name as typed: any language, no control characters, single spaces, no leading space, at most 40. */
export const roomNameInput = (value: string) =>
  value.replace(/\s+/g, " ").replace(/\p{C}/gu, "").trimStart().slice(0, 40)

/** Valid once trimmed: send `name.trim()`. */
export const isRoomName = (name: string) => /^[^\p{C}\s](?:[^\p{C}]{0,38}[^\p{C}\s])?$/u.test(name.trim())

/** A handle (a Bot's or my own) as typed: lowercase letters, digits and _, at most 30. */
export const botHandleInput = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 30)

/** Handles are unique across people and Bots and share this shape. */
export const isBotHandle = (handle: string) => /^[a-z0-9_]{3,30}$/.test(handle)

export const botFormError = () => tClient("bot.formError")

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
