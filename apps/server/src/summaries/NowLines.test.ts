import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { hear, item, summariesAs, summaryWorld } from "../../test/summaries.ts"
import { flush, person, TestApp } from "../../test/support.ts"

it.layer(TestApp, { timeout: 120_000 })("NowLines", (it) => {
  it.effect("each member gets the room's line, marked for whom it waits, until someone writes", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const said = yield* w.talk(10)
      const [ben, cat] = [yield* hear(w.ben.id), yield* hear(w.cat.id)]
      yield* w.reading(
        [item([said[0]!.id], { kind: "needs", people: [w.ben.id as never], due: 5_000 })],
        "Login fix waits",
      )
      yield* flush
      const line = { conversationId: w.cid, text: "Login fix waits", throughSeq: said.at(-1)!.seq }
      const forBen = { ...line, needsMe: true, due: 5_000 }
      const forCat = { ...line, needsMe: false, due: null }
      expect(yield* w.benRpc["summaries.nowLines"]()).toEqual([forBen])
      expect(yield* w.catRpc["summaries.nowLines"]()).toEqual([forCat])
      expect(ben).toContainEqual({ _tag: "NowLineChanged", conversationId: w.cid, line: forBen })
      expect(cat).toContainEqual({ _tag: "NowLineChanged", conversationId: w.cid, line: forCat })
      expect(JSON.stringify(cat)).not.toContain('"needsMe":true')
      yield* w.say(w.ann, "one more")
      expect(yield* w.benRpc["summaries.nowLines"]()).toEqual([])
    }),
  )

  it.effect("nobody outside the room gets it, nor who turned it off", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const dan = yield* person("dan")
      const heard = yield* hear(dan.id)
      yield* w.talk(10)
      yield* w.reading([], "Quiet day")
      yield* flush
      expect(heard).toEqual([])
      expect(yield* (yield* summariesAs(dan))["summaries.nowLines"]()).toEqual([])
      yield* w.catRpc["summaries.setMine"]({ groupId: w.group.id, patch: { nowLine: false } })
      expect(yield* w.catRpc["summaries.nowLines"]()).toEqual([])
      expect(yield* w.benRpc["summaries.nowLines"]()).toHaveLength(1)
      yield* w.groups.removeMember(w.ann.id, w.group.id, w.ben.id as never)
      expect(yield* w.benRpc["summaries.nowLines"]()).toEqual([])
    }),
  )
})
