import { assert, it } from "@effect/vitest"
import { Effect, Fiber, Stream } from "effect"
import { NawahClient } from "../NawahClient.ts"
import { layerFake } from "./backend.ts"
import { FakeDb } from "./db.ts"

it.effect("push settings and devices go through the client", () => {
  const db = new FakeDb()
  return Effect.gen(function* () {
    const { call } = yield* NawahClient
    assert.isNotNull((yield* call("push.server", {})).webKey)
    assert.deepStrictEqual(yield* call("push.setSettings", { patch: { hideText: true } }), {
      enabled: true,
      hideText: true,
    })
    const mine = yield* call("push.register", { device: { _tag: "android", token: "t" } })
    assert.isTrue(mine.current)
    assert.strictEqual((yield* call("push.devices", {})).length, 3)
    yield* call("push.remove", { id: mine.id })
    assert.strictEqual((yield* call("push.devices", {})).length, 2)
  }).pipe(Effect.provide(layerFake(db)))
})

it.effect("a dropped connection fails calls and is heard; back online both work", () => {
  const db = new FakeDb()
  return Effect.gen(function* () {
    const { call, live } = yield* NawahClient
    const heard: Array<string> = []
    const fiber = yield* Effect.forkChild(live.pipe(Stream.runForEach((s) => Effect.sync(() => heard.push(s._tag)))))
    while (heard.length === 0) yield* Effect.promise(() => new Promise((r) => setTimeout(r, 5)))
    yield* Effect.promise(() => new Promise((r) => setTimeout(r, 20)))
    db.trouble.setOnline(false)
    assert.strictEqual((yield* Effect.flip(call("push.settings", {})))._tag, "Offline")
    db.trouble.setOnline(true)
    yield* call("push.settings", {})
    yield* Effect.promise(() => new Promise((r) => setTimeout(r, 20)))
    assert.deepStrictEqual(
      heard.filter((t) => t !== "Event"),
      ["Connected", "Disconnected", "Connected"],
    )
    yield* Fiber.interrupt(fiber)
  }).pipe(Effect.provide(layerFake(db)))
})
