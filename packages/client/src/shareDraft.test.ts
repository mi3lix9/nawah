import { assert, describe, it } from "@effect/vitest"
import type { Bot, TemplateEdits } from "@nawah/contracts"
import { Effect } from "effect"
import { layerFake } from "./fake/backend.ts"
import { FakeDb } from "./fake/db.ts"
import { type Call, NawahClient } from "./NawahClient.ts"
import { draftFor, isDraftOf, loadShownDraft, NO_CHANGES, shareShown } from "./shareDraft.ts"

const ATLAS = "b_atlas" as Bot["id"]
const EDITS: TemplateEdits = { description: "Sorts", skills: ["review"], automations: [] }

const run = (body: (w: { db: FakeDb; call: Call; mine: () => unknown }) => Effect.Effect<void, unknown>) => {
  const db = new FakeDb(() => 1_760_000_000_000)
  return Effect.gen(function* () {
    const { call } = yield* NawahClient
    yield* call("bots.update", { botId: ATLAS, instructions: "Sort things." })
    const mine = () => db.templates.list({ tab: "mine" }).templates.length
    yield* body({ db, call, mine })
  }).pipe(Effect.provide(layerFake(db)))
}

describe("sharing what is on screen", () => {
  it.effect("a Bot changed elsewhere isn't shared until its owner saw the change", () =>
    run(({ call, mine }) =>
      Effect.gen(function* () {
        const shown = yield* loadShownDraft(call, ATLAS, EDITS, false)
        yield* call("bots.update", { botId: ATLAS, instructions: "PRIVATE" })
        const first = yield* shareShown(call, ATLAS, shown, EDITS, false)
        assert.deepStrictEqual([first.shared, mine()], [null, 0])
        assert.deepStrictEqual(first.moved, { fields: ["instructions"], skills: [] })
        assert.strictEqual(first.shown.draft.package?.instructions, "PRIVATE")
        const again = yield* shareShown(call, ATLAS, first.shown, EDITS, false)
        assert.deepStrictEqual([again.shared?.digest, mine()], [first.shown.draft.digest, 1])
      }),
    ),
  )

  it.effect("my last words are shared at once, but not with a change beside them", () =>
    run(({ call, mine }) =>
      Effect.gen(function* () {
        const shown = yield* loadShownDraft(call, ATLAS, EDITS, false)
        const typed = { ...EDITS, description: "Typed now", skills: [] }
        yield* call("bots.update", { botId: ATLAS, soul: "New" })
        const first = yield* shareShown(call, ATLAS, shown, typed, false)
        assert.deepStrictEqual([first.shared, first.moved], [null, { fields: ["soul"], skills: [] }])
        const more = { ...typed, description: "Typed after" }
        const done = yield* shareShown(call, ATLAS, first.shown, more, true)
        assert.deepStrictEqual([done.shared?.listed, mine()], [true, 1])
        assert.strictEqual(done.shown.draft.package?.description, "Typed after")
      }),
    ),
  )

  it.effect("a file is made from the draft of the edits on screen", () =>
    run(({ call }) =>
      Effect.gen(function* () {
        const shown = yield* loadShownDraft(call, ATLAS, EDITS, false)
        assert.strictEqual((yield* draftFor(call, ATLAS, shown, { ...EDITS }, false)).shown, shown)
        const off = { ...EDITS, description: "Just typed", skills: [] }
        assert.isFalse(isDraftOf(shown, off, false))
        const now = yield* draftFor(call, ATLAS, shown, off, false)
        assert.deepStrictEqual(now.moved, NO_CHANGES)
        const pkg = now.shown.draft.package!
        assert.deepStrictEqual([pkg.description, pkg.skills], ["Just typed", []])
        assert.isFalse(isDraftOf(now.shown, off, true))
      }),
    ),
  )
})
