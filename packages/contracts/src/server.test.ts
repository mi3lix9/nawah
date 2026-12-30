import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { emailDomainAllowed, MyServer, OPEN_MY_SERVER, OPEN_RULES, ServerInfo, ServerRules } from "./server.ts"

describe("ServerInfo", () => {
  it("reads an older server, which sends no rules, as an open one", () => {
    expect(Schema.decodeUnknownSync(ServerInfo)({ app: "nawah", name: null })).toEqual({
      app: "nawah",
      name: null,
      rules: OPEN_RULES,
      needsSetup: false,
      accountDeletion: false,
      operator: null,
      contact: null,
      privacyUrl: null,
      termsUrl: null,
      policiesVersion: null,
      policyNotice: null,
      safety: false,
    })
  })

  it("every rule left out has its open default", () => {
    // A server from before summaries has none, so its key defaults to off; everything else reads as an open server.
    expect(Schema.decodeUnknownSync(ServerRules)({})).toEqual({ ...OPEN_RULES, summaries: "off" })
  })
})

it("server.mine from an older server: nothing to agree to", () => {
  const older = { owner: false, canCreateGroups: true, canCreateBots: true, homeGroupId: null }
  expect(Schema.decodeUnknownSync(MyServer)(older)).toEqual(OPEN_MY_SERVER)
})

it("emailDomainAllowed: the exact domain, any case, never a lookalike", () => {
  expect(emailDomainAllowed("Ann@ACME.com", ["acme.com"])).toBe(true)
  expect(emailDomainAllowed("ann@evil-acme.com", ["acme.com"])).toBe(false)
  expect(emailDomainAllowed("ann@sub.acme.com", ["acme.com"])).toBe(false)
  expect(emailDomainAllowed("ann@acme.com", [])).toBe(false)
})

it("MyServer from a server without `admin` reads as not one", () => {
  const { admin: _, ...older } = OPEN_MY_SERVER
  expect(Schema.decodeUnknownSync(MyServer)(older)).toEqual(OPEN_MY_SERVER)
})
