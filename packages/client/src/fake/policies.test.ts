import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { NawahClient } from "../NawahClient.ts"
import { bootstrap } from "../store.ts"
import { FakeDb, layerFake } from "./backend.ts"
import { examplePolicies } from "./policies.ts"

const withFake = <A, E>(options: ConstructorParameters<typeof FakeDb>[1], f: Effect.Effect<A, E>) =>
  f.pipe(Effect.provide(layerFake(new FakeDb(() => 1_000, options))), Effect.scoped)
const lina = { email: "lina@example.com", password: "a good password", displayName: "Lina" }

describe("the simulated server's policies", () => {
  it.effect("sign-up needs an agreement to the version it has", () =>
    withFake(
      { policies: examplePolicies, signedOut: true },
      Effect.gen(function* () {
        const client = yield* NawahClient
        const { policiesVersion } = yield* client.info
        const none = yield* Effect.flip(client.signUp(lina))
        assert.strictEqual(none.code, "policies-changed")
        const old = yield* Effect.flip(client.signUp({ ...lina, agreed: { version: "0.9", oldEnough: true } }))
        assert.strictEqual(old.code, "policies-changed")
        yield* client.signUp({ ...lina, agreed: { version: policiesVersion!, oldEnough: true } })
        assert.isTrue((yield* bootstrap(client.call)).myServer.agreed)
      }),
    ),
  )
  it.effect("someone from before them posts once they agreed", () =>
    withFake(
      { policies: examplePolicies, mustAgree: true },
      Effect.gen(function* () {
        const client = yield* NawahClient
        const store = yield* bootstrap(client.call)
        assert.isFalse(store.myServer.agreed)
        const row = store.home.find((r) => r.type === "conversation")!
        const send = client.call("messages.send", {
          conversationId: row.type === "conversation" ? row.conversation.id : ("" as never),
          body: "Hello",
          clientId: "client-hello",
          threadRootId: null,
          alsoSentToRoom: false,
        })
        assert.include(yield* Effect.flip(send), { _tag: "Forbidden", code: "agree-first" })
        const agreed = yield* client.call("server.agree", { version: "1.1", oldEnough: true })
        assert.isTrue(agreed.agreed)
        yield* send
      }),
    ),
  )
  it.effect("without them it has no pages and asks for nothing", () =>
    withFake(
      {},
      Effect.gen(function* () {
        const client = yield* NawahClient
        assert.isNull(yield* client.policy("privacy", "en"))
        assert.isNull((yield* client.info).policiesVersion)
      }),
    ),
  )
})
