import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { emailDomainAllowed, OPEN_RULES, ServerInfo, ServerRules } from "./server.ts"

describe("ServerInfo", () => {
  it("reads an older server, which sends no rules, as an open one", () => {
    expect(Schema.decodeUnknownSync(ServerInfo)({ app: "nawah", name: null })).toEqual({
      app: "nawah",
      name: null,
      rules: OPEN_RULES,
      needsSetup: false,
      accountDeletion: false,
    })
  })

  it("every rule left out has its open default", () => {
    // A server from before summaries has none, so its key defaults to off; everything else reads as an open server.
    expect(Schema.decodeUnknownSync(ServerRules)({})).toEqual({ ...OPEN_RULES, summaries: "off" })
  })
})

it("emailDomainAllowed: the exact domain, any case, never a lookalike", () => {
  expect(emailDomainAllowed("Ann@ACME.com", ["acme.com"])).toBe(true)
  expect(emailDomainAllowed("ann@evil-acme.com", ["acme.com"])).toBe(false)
  expect(emailDomainAllowed("ann@sub.acme.com", ["acme.com"])).toBe(false)
  expect(emailDomainAllowed("ann@acme.com", [])).toBe(false)
})
