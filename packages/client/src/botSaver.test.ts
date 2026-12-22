import { assert, describe, it } from "@effect/vitest"
import type { Bot } from "@nawah/contracts"
import { Effect } from "effect"
import { makeBotSaver } from "./botSaver.ts"

const bot = (o: Partial<Bot>) => ({ displayName: "Atlas", paused: false, role: "", ...o }) as Bot

/** A server that answers when told to, and keeps what each call carried. */
const setup = () => {
  let shown = bot({})
  const calls: Array<{ base: Bot; patch: Partial<Bot>; ok: () => void; fail: () => void }> = []
  const save = makeBotSaver({
    read: () => shown,
    show: (b) => (shown = b),
    send: (base, patch) =>
      new Promise((resolve, reject) =>
        calls.push({ base, patch, ok: () => resolve({ ...base, ...patch }), fail: () => reject(new Error("no")) }),
      ),
  })
  return { save, calls, shown: () => shown }
}
const tick = Effect.promise(() => new Promise((r) => setTimeout(r, 0)))

describe("makeBotSaver", () => {
  it.live("shows every change at once and sends them one by one, on the saved Bot", () =>
    Effect.gen(function* () {
      const { save, calls, shown } = setup()
      const a = save({ displayName: "Nettra" })
      const b = save({ paused: true })
      assert.deepStrictEqual([shown().displayName, shown().paused], ["Nettra", true])
      yield* tick
      assert.strictEqual(calls.length, 1)
      calls[0]!.ok()
      yield* Effect.promise(() => a)
      // The first answer doesn't put the second change back.
      assert.isTrue(shown().paused)
      yield* tick
      // The second call's other fields are the saved ones, not those from before the first.
      assert.strictEqual(calls[1]!.base.displayName, "Nettra")
      assert.deepStrictEqual(calls[1]!.patch, { paused: true })
      calls[1]!.ok()
      yield* Effect.promise(() => b)
      assert.deepStrictEqual([shown().displayName, shown().paused], ["Nettra", true])
    }),
  )
  it.live("a failure takes back only its own change, and the next one still goes", () =>
    Effect.gen(function* () {
      const { save, calls, shown } = setup()
      const a = save({ displayName: "Nettra" }).then(
        () => "saved",
        () => "failed",
      )
      const b = save({ paused: true })
      yield* tick
      calls[0]!.fail()
      assert.strictEqual(yield* Effect.promise(() => a), "failed")
      assert.deepStrictEqual([shown().displayName, shown().paused], ["Atlas", true])
      yield* tick
      assert.strictEqual(calls[1]!.base.displayName, "Atlas")
      calls[1]!.ok()
      yield* Effect.promise(() => b)
      assert.isTrue(shown().paused)
    }),
  )
  it.live("a change made from the Bot is made again on what was saved", () =>
    Effect.gen(function* () {
      const { save, calls, shown } = setup()
      const add = (s: string) => (b: Bot) => ({ role: b.role + s })
      const a = save(add("a")).catch(() => null)
      const b = save(add("b"))
      assert.strictEqual(shown().role, "ab")
      yield* tick
      calls[0]!.fail()
      yield* Effect.promise(() => a)
      yield* tick
      assert.deepStrictEqual(calls[1]!.patch, { role: "b" })
      calls[1]!.ok()
      yield* Effect.promise(() => b)
      assert.strictEqual(shown().role, "b")
    }),
  )
})
