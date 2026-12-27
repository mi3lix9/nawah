import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { FakeDb, layerFake } from "./fake/backend.ts"
import { inviteFacts, inviteOf, invitePath, type InviteView, lookUpInvite } from "./invites.ts"
import { NawahClient } from "./NawahClient.ts"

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
    assert.deepStrictEqual(inviteOf("https://chat.example/u/hussein"), {
      kind: "person",
      code: "hussein",
      origin: "https://chat.example",
    })
    assert.deepStrictEqual(inviteOf("7s3x9h7qwk"), { ...group, origin: null })
  })
  it("is nothing else", () => {
    for (const text of [
      "",
      "hello",
      "two words",
      "https://example.com/about",
      "https://example.com/join/",
      "a%b/join/abcdef",
    ])
      assert.isNull(inviteOf(text), text)
  })
  it("opens at its own address", () => {
    assert.strictEqual(invitePath({ kind: "group", code: "abc" }), "/join/abc")
    assert.strictEqual(invitePath({ kind: "channel", code: "abc" }), "/cj/abc")
    assert.strictEqual(invitePath({ kind: "person", code: "abc" }), "/u/abc")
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

describe("what an invite opens, before sign-in", () => {
  const look = (kind: "group" | "channel" | "person", code: string, older = false) =>
    Effect.gen(function* () {
      const client = yield* NawahClient
      return yield* lookUpInvite(older ? { ...client, inviteCard: () => Effect.succeed(null) } : client, { kind, code })
    }).pipe(Effect.provide(layerFake(new FakeDb(Date.now, { signedOut: true }))))
  const shown = (v: InviteView) => (v._tag === "Dead" ? v.why : v.name)

  it.effect("a Group comes with its Members and who sent it", () =>
    Effect.gen(function* () {
      const view = yield* look("group", "welcome")
      assert.strictEqual(shown(view), "Nawah Team")
      assert.isTrue(view._tag === "Works" && view.by !== null && view.count !== null && view.count > 1)
    }),
  )
  it.effect("a dead one says why", () =>
    Effect.gen(function* () {
      assert.strictEqual(shown(yield* look("group", "ended-one")), "ended")
      assert.strictEqual(shown(yield* look("group", "used-up")), "used-up")
      assert.strictEqual(shown(yield* look("group", "stopped-one")), "stopped")
      assert.strictEqual(shown(yield* look("group", "nobody-made-it")), "unknown")
    }),
  )
  it.effect("a person's link and a Channel's", () =>
    Effect.gen(function* () {
      assert.strictEqual(shown(yield* look("person", "hussein")), "Hussein Al-Hakim")
      assert.strictEqual(shown(yield* look("person", "nobody")), "unknown")
      assert.strictEqual(shown(yield* look("channel", "design-weekly")), "Design Weekly")
      assert.strictEqual(shown(yield* look("channel", "nothing")), "unknown")
    }),
  )
  it.effect("a server from before Group cards still shows the Group", () =>
    Effect.gen(function* () {
      const view = yield* look("group", "welcome", true)
      assert.strictEqual(shown(view), "Nawah Team")
      assert.isTrue(view._tag === "Works" && view.by === null && view.count !== null)
      assert.strictEqual(shown(yield* look("group", "stopped-one", true)), "unknown")
    }),
  )
})
