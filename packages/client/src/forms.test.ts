import { describe, expect, it } from "@effect/vitest"
import type { Question, T3Model } from "@nawah/contracts"
import {
  type AnswerDraft,
  answersOf,
  botHandleInput,
  DEFAULT_RUNTIME_MODE,
  isBotHandle,
  isRoomName,
  noAutoProvider,
  pickAnswer,
  projectDefaultMayLackAuto,
  roomNameInput,
  RUNTIME_MODES,
  signInErrors,
  signUpErrors,
  signUpRequest,
  typeAnswer,
} from "./forms.ts"

describe("forms", () => {
  it("room names take any language and single spaces, at most 40", () => {
    expect(roomNameInput("Design Review!")).toBe("Design Review!")
    expect(roomNameInput("  الإدارة   العامة")).toBe("الإدارة العامة")
    expect(roomNameInput("a\u0000b\nc")).toBe("ab c")
    expect(isRoomName("الإدارة العامة")).toBe(true)
    expect(isRoomName("Design Review ")).toBe(true)
    expect(isRoomName("   ")).toBe(false)
    expect(isRoomName("x".repeat(41))).toBe(false)
    expect(roomNameInput("x".repeat(50))).toHaveLength(40)
    expect(isRoomName("design-review")).toBe(true)
    expect(isRoomName("")).toBe(false)
  })

  it("Bot handles are 3–30 of a–z, 0–9 and _", () => {
    expect(botHandleInput("At-las_1")).toBe("atlas_1")
    expect(isBotHandle("ab")).toBe(false)
    expect(isBotHandle("atlas")).toBe(true)
  })

  const form = { email: "ann@test.dev", password: "correct horse", handle: "", displayName: "Ann" }

  it("sign-up sends a lowercase handle, and leaves a blank one out", () => {
    expect(signUpRequest({ ...form, handle: " @Ann_Lee " })).toEqual({ ...form, handle: "ann_lee" })
    expect(signUpRequest({ ...form, email: " ann@test.dev ", displayName: " Ann " })).toEqual({
      email: "ann@test.dev",
      password: "correct horse",
      displayName: "Ann",
    })
  })

  it("sign-up errors name each wrong field; a blank handle is fine", () => {
    expect(signUpErrors(form)).toEqual({})
    expect(signUpErrors({ ...form, handle: "AnnLee" })).toEqual({})
    expect(Object.keys(signUpErrors({ email: "", password: "short", handle: "a-b!", displayName: " " }))).toEqual([
      "email",
      "password",
      "handle",
      "displayName",
    ])
    expect(signUpErrors({ ...form, email: "ann@" }).email).toContain("name@example.com")
    expect(signUpErrors({ ...form, password: "12345" }).password).toContain("3 more")
    expect(signUpErrors({ ...form, handle: "ab" }).handle).toContain("at least 3")
    expect(signUpErrors({ ...form, handle: "ann.lee" }).handle).toContain("only English letters")
    expect(signInErrors({ email: "ann@test.dev", password: "" })).toEqual({ password: "Write your password here." })
  })
})

describe("question answers", () => {
  const q = (o: Partial<Question> & { id: string }): Question => ({
    header: "H",
    question: "Q?",
    options: [
      { label: "A", description: "", value: null },
      { label: "B", description: "", value: "b" },
    ],
    multiSelect: false,
    allowCustomAnswer: false,
    ...o,
  })

  it("needs every question answered; single picks one, multi sends a list, free text wins for single", () => {
    const qs = [q({ id: "one" }), q({ id: "many", multiSelect: true }), q({ id: "own", allowCustomAnswer: true })]
    expect(answersOf(qs, {})).toBeNull()
    let d: AnswerDraft = {}
    d = { ...d, one: pickAnswer(qs[0]!, d.one, "A") }
    d = { ...d, one: pickAnswer(qs[0]!, d.one, "b") }
    d = { ...d, many: pickAnswer(qs[1]!, d.many, "A") }
    d = { ...d, many: pickAnswer(qs[1]!, d.many, "b") }
    d = { ...d, many: pickAnswer(qs[1]!, d.many, "A") }
    expect(answersOf(qs, d)).toBeNull()
    d = { ...d, own: typeAnswer(qs[2]!, pickAnswer(qs[2]!, d.own, "A"), "  my way ") }
    expect(answersOf(qs, d)).toEqual({ one: "b", many: ["b"], own: "my way" })
    expect(answersOf(qs, { ...d, own: { picked: [], custom: "  " } })).toBeNull()
  })
})

describe("Bot run settings", () => {
  const model = (provider: string, runtimeModes: T3Model["runtimeModes"]): T3Model => ({
    selection: { instanceId: provider.toLowerCase(), model: "m" },
    label: "M",
    provider,
    runtimeModes,
  })

  it("offers the four modes, Auto by default", () => {
    expect(RUNTIME_MODES).toEqual(["approval-required", "auto-accept-edits", "auto", "full-access"])
    expect(DEFAULT_RUNTIME_MODE).toBe("auto")
  })

  it("noAutoProvider: only for Auto on a model whose provider lists modes without auto; an empty list allows all", () => {
    const codex = model("Codex", ["approval-required", "full-access"])
    expect(noAutoProvider("auto", codex)).toBe("Codex")
    expect(noAutoProvider("full-access", codex)).toBeNull()
    expect(noAutoProvider("auto", model("Claude", ["auto", "full-access"]))).toBeNull()
    expect(noAutoProvider("auto", model("Any", []))).toBeNull()
    expect(noAutoProvider("auto", undefined)).toBeNull()
  })

  it("projectDefaultMayLackAuto: an Auto Bot on Project default, on a machine where some provider has no Auto", () => {
    const codex = model("Codex", ["approval-required", "full-access"])
    const claude = model("Claude", ["auto", "full-access"])
    expect(projectDefaultMayLackAuto("auto", null, [claude, codex])).toBe(true)
    expect(projectDefaultMayLackAuto("auto", null, [claude, model("Any", [])])).toBe(false)
    expect(projectDefaultMayLackAuto("approval-required", null, [codex])).toBe(false)
    expect(projectDefaultMayLackAuto("auto", claude.selection, [claude, codex])).toBe(false)
  })
})
