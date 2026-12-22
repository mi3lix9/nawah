import { assert, describe, it } from "@effect/vitest"
import { OPEN_RULES, type ServerInfo, type ServerRules, WORKSPACE_RULES } from "@nawah/contracts"
import {
  type AuthForm,
  canSignUp,
  emailCodeInput,
  firstScreen,
  inviteCodeOf,
  needsInvite,
  resetErrors,
  signInFormErrors,
  signInWith,
  stepErrors,
  stepOfErrors,
  signUpSteps,
  signUpWith,
} from "./authFlow.ts"

const server = (rules: Partial<ServerRules> = {}, needsSetup = false): ServerInfo => ({
  app: "nawah",
  name: "Acme",
  rules: { ...OPEN_RULES, ...rules },
  needsSetup,
})
const workspace = (rules: Partial<ServerRules> = {}, needsSetup = false) =>
  server({ ...WORKSPACE_RULES, ...rules }, needsSetup)
const DOMAINS = { email: true, emailDomains: ["acme.com", "acme.sa"] }
const nobody = { by: null, notOwner: false } as const
const form: AuthForm = {
  email: " sara@acme.com ",
  password: "long enough",
  displayName: "Sara",
  handle: "",
  inviteCode: "",
  setupCode: "",
  emailCode: "",
}

describe("the first screen", () => {
  it("an open server that sets nothing keeps the welcome story, also from an invite link", () => {
    assert.strictEqual(firstScreen(server(), false), "welcome")
    assert.strictEqual(firstScreen(server(), true), "welcome")
    assert.deepStrictEqual(signUpSteps(server(), nobody), ["account", "profile"])
  })
  it("a workspace leads with joining, a closed server with signing in", () => {
    assert.strictEqual(firstScreen(workspace(), false), "sign-up")
    assert.strictEqual(firstScreen(workspace({ signUp: "closed" }), false), "sign-in")
    assert.strictEqual(firstScreen(server({ signUp: "closed" }), true), "sign-in")
    assert.isFalse(canSignUp(server({ signUp: "closed" }), false))
  })
  it("an invite-only server opens on the invite for someone who has a link", () => {
    assert.strictEqual(firstScreen(server({ signUp: "invite" }), false), "welcome")
    assert.strictEqual(firstScreen(server({ signUp: "invite" }), true), "sign-up")
  })
})

describe("sign-up steps", () => {
  it("setting up asks for the code whatever sign-up says", () => {
    const info = workspace({ signUp: "closed" }, true)
    assert.strictEqual(firstScreen(info, false), "sign-up")
    assert.isTrue(canSignUp(info, false))
    assert.deepStrictEqual(signUpSteps(info, nobody), ["setup", "account", "profile"])
  })
  it("only an open server lets others past its setup", () => {
    const notOwner = { by: null, notOwner: true }
    assert.deepStrictEqual(signUpSteps(server({ createGroups: "owner" }, true), notOwner), ["account", "profile"])
    assert.strictEqual(signUpSteps(workspace({}, true), notOwner)[0], "setup")
  })
  it("invite first, a work email instead where the owner allows domains and can send email", () => {
    assert.strictEqual(signUpSteps(workspace(), nobody)[0], "invite")
    assert.strictEqual(signUpSteps(workspace(DOMAINS), nobody)[0], "invite")
    const byEmail = { by: "email", notOwner: false } as const
    assert.deepStrictEqual(signUpSteps(workspace(DOMAINS), byEmail), ["workEmail", "code", "account", "profile"])
    assert.strictEqual(signUpSteps(workspace({ emailDomains: ["acme.com"] }), byEmail)[0], "invite")
  })
  it("open with domains goes by email; an invite also works", () => {
    assert.strictEqual(signUpSteps(server(DOMAINS), nobody)[0], "workEmail")
    assert.strictEqual(signUpSteps(server(DOMAINS), { by: "invite", notOwner: false })[0], "invite")
  })
  it("an error opens the first step that shows its field", () => {
    const steps = signUpSteps(workspace(DOMAINS), { by: "email", notOwner: false })
    assert.strictEqual(stepOfErrors(steps, { email: "taken" }), "workEmail")
    assert.strictEqual(stepOfErrors(steps, { emailCode: "wrong", handle: "taken" }), "code")
    assert.isNull(stepOfErrors(steps, { inviteCode: "used up" }))
  })
})

describe("fields", () => {
  it("takes an invite as a code or a full link", () => {
    assert.strictEqual(inviteCodeOf("  abc-123 "), "abc-123")
    assert.strictEqual(inviteCodeOf("https://chat.acme.com/join/abc123?x=1#y"), "abc123")
    assert.strictEqual(inviteCodeOf("chat.acme.com/join/abc123/"), "abc123")
    assert.isNull(inviteCodeOf(""))
    assert.isNull(inviteCodeOf("https://acme.com/about"))
    assert.isNull(inviteCodeOf("two words"))
  })
  it("keeps six digits of a pasted code, Arabic ones too", () => {
    assert.strictEqual(emailCodeInput("123 456 7"), "123456")
    assert.strictEqual(emailCodeInput("١٢٣٤٥٦"), "123456")
  })
  it("a work email must be at an allowed domain", () => {
    assert.deepStrictEqual(stepErrors(workspace(DOMAINS), "workEmail", form), {})
    const other = stepErrors(workspace(DOMAINS), "workEmail", { ...form, email: "sara@gmail.com" })
    assert.include(other.email, "@acme.com")
    assert.include(other.email, "@acme.sa")
  })
  it("a step complains only about its own fields", () => {
    assert.deepStrictEqual(stepErrors(server(), "account", { ...form, displayName: "" }), {})
    assert.hasAllKeys(stepErrors(server(), "account", { ...form, email: "", password: "x" }), ["email", "password"])
    assert.hasAllKeys(resetErrors({ ...form, emailCode: "12", password: "x" }), ["emailCode", "password"])
  })
})

describe("what is sent", () => {
  const typed = { ...form, inviteCode: "https://x.io/join/abc", setupCode: " s3cret ", emailCode: "123456" }
  it("sign-up sends only the proof its steps asked for", () => {
    const base = { email: "sara@acme.com", password: "long enough", displayName: "Sara" }
    assert.deepStrictEqual(signUpWith(["account", "profile"], typed), base)
    assert.deepStrictEqual(signUpWith(["invite", "account", "profile"], typed), { ...base, inviteCode: "abc" })
    assert.deepStrictEqual(signUpWith(["setup", "account", "profile"], typed), { ...base, setupCode: "s3cret" })
    assert.deepStrictEqual(signUpWith(["workEmail", "code", "account", "profile"], typed), {
      ...base,
      emailCode: "123456",
    })
  })
  it("sign-in carries an invite only into a workspace, and the setup code only while setting up", () => {
    const base = { email: "sara@acme.com", password: "long enough" }
    assert.deepStrictEqual(signInWith(server(), false, typed), base)
    assert.deepStrictEqual(signInWith(workspace(), false, typed), { ...base, inviteCode: "abc" })
    assert.deepStrictEqual(signInWith(workspace({}, true), false, typed), { ...base, setupCode: "s3cret" })
  })
  it("someone outside the workspace is asked for an invite in place", () => {
    assert.isTrue(needsInvite({ message: "You're not in this workspace. Ask an admin for an invite link." }))
    assert.isFalse(needsInvite({ message: "Wrong email or password" }))
    assert.hasAllKeys(signInFormErrors(workspace(), false, true, form), ["inviteCode"])
    assert.deepStrictEqual(signInFormErrors(workspace(), false, false, form), {})
  })
})
