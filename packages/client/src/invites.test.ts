import { assert, describe, it } from "@effect/vitest"
import { inviteFacts, inviteOf, invitePath } from "./invites.ts"

const meta = (description: string) => ({ title: "Book club", description, image: null })

describe("an invite as people paste it", () => {
  it("is a link to a Group or a Channel, with its server", () => {
    const group = { kind: "group", code: "7s3x9h7qwk" } as const
    assert.deepStrictEqual(inviteOf(" https://Chat.example/join/7s3x9h7qwk?x=1 "), {
      ...group,
      origin: "https://chat.example",
    })
    assert.deepStrictEqual(inviteOf("chat.example:8443/join/7s3x9h7qwk/"), {
      ...group,
      origin: "https://chat.example:8443",
    })
    assert.deepStrictEqual(inviteOf("http://localhost:4411/cj/abc"), {
      kind: "channel",
      code: "abc",
      origin: "http://localhost:4411",
    })
    assert.deepStrictEqual(inviteOf("7s3x9h7qwk"), { ...group, origin: null })
  })
  it("is nothing else", () => {
    for (const text of ["", "hello", "two words", "https://example.com/about", "https://example.com/join/"])
      assert.isNull(inviteOf(text), text)
  })
  it("opens at its own address", () => {
    assert.strictEqual(invitePath({ kind: "group", code: "abc" }), "/join/abc")
    assert.strictEqual(invitePath({ kind: "channel", code: "abc" }), "/cj/abc")
  })
})

describe("what the server says about it", () => {
  it("gives the count and the Channel's own words, not the English around them", () => {
    assert.deepStrictEqual(inviteFacts(meta("Join this Group on Nawah · 1,204 members")), { count: 1204, about: null })
    assert.deepStrictEqual(inviteFacts(meta("Join this Group on Nawah · 1 member")), { count: 1, about: null })
    assert.deepStrictEqual(
      inviteFacts(meta("Join this channel on Nawah · @weekly · 248 subscribers · Design · every Thursday")),
      { count: 248, about: "Design · every Thursday" },
    )
    assert.deepStrictEqual(inviteFacts(meta("")), { count: null, about: null })
  })
})
