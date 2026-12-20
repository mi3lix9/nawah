import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { NawahClient } from "../NawahClient.ts"
import { layerFake } from "./backend.ts"
import { FakeDb } from "./db.ts"

const T0 = 1_760_000_000_000
const world = () => {
  const db = new FakeDb(() => T0)
  return { db, layer: layerFake(db) }
}
const general = (db: FakeDb) => db.groupInfo("g_team").rooms.find((r) => r.room.name === "general")!.room.conversationId

describe("link previews in the fake", () => {
  it.effect("links.preview answers a made-up card named after the host", () =>
    Effect.gen(function* () {
      const { call } = yield* NawahClient
      const p = yield* call("links.preview", { url: "https://example.com/a" })
      assert.deepStrictEqual([p?.siteName, p?.title, p?.image], ["example.com", "Preview of example.com", null])
    }).pipe(Effect.provide(world().layer)),
  )

  it.effect("send previews the first link, the chosen one, or none; the author removes it", () => {
    const { db, layer } = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const base = { conversationId: general(db), threadRootId: null, alsoSentToRoom: false }
      const body = "see https://a.dev/x. and https://b.dev"
      const auto = yield* call("messages.send", { ...base, body, clientId: "client-l1-0000" })
      assert.strictEqual(auto.linkPreview?.url, "https://a.dev/x")
      const chosen = yield* call("messages.send", {
        ...base,
        body,
        clientId: "client-l2-0000",
        linkPreview: { url: "https://b.dev" },
      })
      assert.strictEqual(chosen.linkPreview?.siteName, "b.dev")
      const none = yield* call("messages.send", { ...base, body, clientId: "client-l3-0000", linkPreview: null })
      assert.isNull(none.linkPreview)
      const wrong = yield* Effect.flip(
        call("messages.send", { ...base, body, clientId: "client-l4-0000", linkPreview: { url: "https://c.dev" } }),
      )
      assert.strictEqual(wrong._tag, "Invalid")
      const removed = yield* call("messages.removeLinkPreview", { messageId: auto.id })
      assert.isNull(removed.linkPreview)
    }).pipe(Effect.provide(layer))
  })
})
