import { describe, expect, it } from "@effect/vitest"
import { PersonId } from "@nawah/contracts"
import type { Account } from "../../accounts/accounts.ts"
import { inviteAccount, inviteLink, joinPath, parseInvite, peekInvite, rememberInvite, takeInvite } from "./invite.ts"

const account = (id: string, serverUrl: string): Account => ({
  id,
  serverUrl,
  serverName: null,
  person: { id: PersonId.make(`p_${id}`), handle: "sara", displayName: "Sara", avatarColor: "#000" },
})

describe("invite links", () => {
  it("the shared link round-trips with its server", () => {
    expect(parseInvite(inviteLink("http://10.0.2.2:4430", "AbC123xyz_"))).toEqual({
      code: "AbC123xyz_",
      server: "http://10.0.2.2:4430",
    })
  })

  it("reads app paths, Expo Go links and the web's hash links", () => {
    expect(parseInvite("/join/abc")).toEqual({ code: "abc", server: null })
    expect(parseInvite("exp://10.0.2.2:8083/--/join/abc")).toEqual({ code: "abc", server: null })
    expect(parseInvite("https://chat.example.com/#/join/abc")).toEqual({ code: "abc", server: null })
    expect(parseInvite("nawah://join/abc?server=HTTPS%3A%2F%2FChat.Example.com%2F")).toEqual({
      code: "abc",
      server: "https://chat.example.com",
    })
  })

  it("a malformed server escape keeps the code and drops the server instead of throwing", () => {
    expect(parseInvite("nawah://join/abc?server=%")).toEqual({ code: "abc", server: null })
    expect(parseInvite("nawah://join/abc?server=%E0%A4%A")).toEqual({ code: "abc", server: null })
  })

  it("ignores other links", () => {
    expect(parseInvite("/g/g_1")).toBeNull()
    expect(parseInvite("https://example.com/join")).toBeNull()
    expect(parseInvite("nawah://join/")).toBeNull()
  })
})

describe("inviteAccount", () => {
  const a = account("a", "https://one.example")
  const b = account("b", "https://two.example")
  it("no server or the active server: the active account", () => {
    expect(inviteAccount([a, b], a, null)._tag).toBe("active")
    expect(inviteAccount([a, b], a, "https://one.example")._tag).toBe("active")
  })
  it("another account's server: switch to it", () => {
    expect(inviteAccount([a, b], a, "https://two.example")).toEqual({ _tag: "switch", account: b })
  })
  it("a server with no account here: add one", () => {
    expect(inviteAccount([a, b], a, "https://three.example")._tag).toBe("add")
  })
})

describe("an invite waiting for sign-in", () => {
  it("is taken once", () => {
    rememberInvite({ code: "abc", server: "http://10.0.2.2:4430" })
    expect(takeInvite()).toEqual({ code: "abc", server: "http://10.0.2.2:4430" })
    expect(takeInvite()).toBeNull()
  })
  it("can be looked at without taking it, so sign-in can pick its server", () => {
    rememberInvite({ code: "abc", server: "http://10.0.2.2:4430" })
    expect(peekInvite()?.server).toBe("http://10.0.2.2:4430")
    expect(takeInvite()?.code).toBe("abc")
  })
  it("opens the Join screen with its server", () => {
    expect(joinPath({ code: "abc", server: "http://10.0.2.2:4430" })).toBe(
      "/join/abc?server=http%3A%2F%2F10.0.2.2%3A4430",
    )
    expect(joinPath({ code: "abc", server: null })).toBe("/join/abc")
  })
})
