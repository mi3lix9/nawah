import { assert, describe, it } from "@effect/vitest"
import type { Bot, BotGroupPlace } from "@nawah/contracts"
import { Effect } from "effect"
import { makeSaver } from "./botSaver.ts"
import { FakeDb } from "./fake/db.ts"

const bot = (o: Partial<Bot>) => ({ displayName: "Atlas", paused: false, role: "", ...o }) as Bot

/** A server that answers when told to, and keeps what each call carried. */
const setup = () => {
  let shown = bot({})
  const calls: Array<{ base: Bot; patch: Partial<Bot>; ok: () => void; fail: () => void }> = []
  const save = makeSaver({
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

describe("makeSaver", () => {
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

  it.live("a Group's settings: an earlier answer never puts back a later change, on a slow server", () =>
    Effect.gen(function* () {
      const db = new FakeDb(() => 1_760_000_000_000)
      const [first] = db.placesOf("b_atlas")
      let shown = first!
      const seen: Array<string> = []
      // The first call takes longest: sent side by side, it would answer last.
      const delays = [30, 10, 0]
      const save = makeSaver<BotGroupPlace>({
        read: () => shown,
        show: (p) => {
          shown = p
          seen.push(`${p.memberMode} ${p.replyIn}`)
        },
        send: (_, patch) =>
          new Promise((resolve) =>
            setTimeout(() => resolve(db.setPlace("b_atlas", first!.groupId, patch)), delays.shift()),
          ),
      })
      const all = [
        save({ memberMode: "auto" }),
        save({ replyIn: "mention-or-reply" }),
        save({ memberMode: "full-access" }),
      ]
      yield* Effect.promise(() => Promise.all(all))
      assert.deepStrictEqual([shown.memberMode, shown.replyIn], ["full-access", "mention-or-reply"])
      // From the third change on the screen never went back.
      assert.deepStrictEqual([...new Set(seen.slice(2))], ["full-access mention-or-reply"])
      assert.strictEqual(db.placeOf("b_atlas", first!.groupId).memberMode, "full-access")
    }),
  )
})
