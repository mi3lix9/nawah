import { assert, describe, it } from "@effect/vitest"
import { type Bot, CAPABILITY_BOT_RECIPES, CAPABILITY_BOT_SKILLS, type GroupId } from "@nawah/contracts"
import { Effect } from "effect"
import { layerFake } from "./fake/backend.ts"
import { FakeDb } from "./fake/db.ts"
import { type Call, NawahClient } from "./NawahClient.ts"
import { createBot, EMPTY_NEW_BOT, newBotGap, newBotModes, placesOn, templateChangedTo } from "./newBot.ts"
import { loadTemplate, loadTemplateDraft, resolveGithubTemplate, shareTemplate } from "./templates.ts"
import { emptyStore } from "./store.ts"
import { changedSinceShared, editsFromShared } from "./templateText.ts"

const SWEEPER = {
  _tag: "github",
  repository: "cobusgreyling/grok-bot-templates",
  path: "templates/ci-sweeper",
} as const
const ATLAS = "b_atlas" as Bot["id"]
const FULL = { capabilities: [CAPABILITY_BOT_RECIPES, CAPABILITY_BOT_SKILLS] }

const run = (body: (w: { db: FakeDb; call: Call }) => Effect.Effect<void, unknown>) => {
  const db = new FakeDb(() => 1_760_000_000_000)
  return Effect.gen(function* () {
    const { call } = yield* NawahClient
    yield* body({ db, call })
  }).pipe(Effect.provide(layerFake(db)))
}

describe("New Bot", () => {
  it("asks for what is missing, in order", () => {
    const filled = { ...EMPTY_NEW_BOT, connectorId: "k", displayName: "Ada", handle: "ada" }
    assert.strictEqual(newBotGap({ ...filled, kind: "group" }, FULL, null), "group")
    assert.strictEqual(newBotGap(filled, null, null), "computer")
    assert.strictEqual(newBotGap(filled, { capabilities: [] }, null), "place")
    assert.strictEqual(newBotGap({ ...filled, place: "project" }, { capabilities: [] }, null), "project")
    assert.strictEqual(newBotGap({ ...filled, displayName: " " }, FULL, null), "name")
    assert.strictEqual(newBotGap({ ...filled, handle: "a" }, FULL, null), "handle")
    assert.isNull(newBotGap(filled, FULL, null))
  })

  it("stores the mode that was chosen, not the stand-in of a model without it", () => {
    const model = { runtimeModes: ["approval-required", "full-access"] } as never
    assert.deepStrictEqual(newBotModes(emptyStore, "auto", model), { stored: "auto", runs: "full-access" })
    assert.deepStrictEqual(newBotModes(emptyStore, "auto", undefined), { stored: "auto", runs: "auto" })
    const rules = { ...emptyStore.server.rules, botMaxAccess: "approval-required" as const }
    const capped = { ...emptyStore, server: { ...emptyStore.server, rules } }
    assert.strictEqual(newBotModes(capped, "auto", model).stored, "approval-required")
  })

  it.effect("each kind, from scratch and from a template", () =>
    run(({ db, call }) =>
      Effect.gen(function* () {
        const form = { ...EMPTY_NEW_BOT, connectorId: db.connectors[0]!.id, displayName: "Ada", soul: "Kind" }
        const mine = yield* createBot(call, { ...form, handle: "ada" }, null, "UTC")
        assert.deepStrictEqual([mine.kind, mine.ownFolder, mine.soul], ["me", true, "Kind"])
        const team = { ...form, kind: "group", homeGroupId: "g_team" as GroupId, handle: "ada_team" } as const
        assert.strictEqual((yield* createBot(call, team, null, "UTC")).homeGroupId, "g_team")
        const template = yield* loadTemplate(call, SWEEPER)
        assert.deepStrictEqual(placesOn(FULL, template), { own: true, project: false })
        const swept = yield* createBot(call, { ...form, kind: "everywhere", handle: "sweep" }, template, "UTC")
        assert.deepStrictEqual([swept.kind, swept.instructions], ["everywhere", template.package.instructions])
      }),
    ),
  )

  it.effect("says when the template isn't what was shown any more", () =>
    run(({ db, call }) =>
      Effect.gen(function* () {
        const shown = yield* loadTemplate(call, SWEEPER)
        assert.isNull(yield* templateChangedTo(call, shown))
        db.templates.release(SWEEPER, { soul: "New" })
        const now = yield* templateChangedTo(call, shown)
        assert.strictEqual(now?.package.soul, "New")
        db.templates.takeDown(SWEEPER)
        assert.strictEqual((yield* templateChangedTo(call, now!))?.status.blocked, "repository")
        const { choices } = yield* resolveGithubTemplate(call, "example/bots")
        assert.strictEqual(choices.length, 2)
      }),
    ),
  )

  it.effect("sharing again starts from what is shared, and says what changed since", () =>
    run(({ call }) =>
      Effect.gen(function* () {
        yield* call("bots.update", { botId: ATLAS, instructions: "Sort things." })
        const edits = { description: "Sorts things", license: "MIT", skills: ["review"], automations: [] }
        const draft = yield* loadTemplateDraft(call, ATLAS, edits)
        const shared = yield* shareTemplate(call, ATLAS, { ...draft, digest: draft.digest! }, edits, false)
        const before = (yield* loadTemplate(call, { _tag: "server", id: shared.id })).package
        const again = editsFromShared(before, yield* loadTemplateDraft(call, ATLAS))
        const same = yield* loadTemplateDraft(call, ATLAS, again)
        assert.strictEqual(same.digest, shared.digest)
        assert.deepStrictEqual(changedSinceShared(before, same.package!), { fields: [], skills: [] })
        yield* call("bots.update", { botId: ATLAS, soul: "Brief" })
        const next = yield* loadTemplateDraft(call, ATLAS, { ...again, skills: [] })
        assert.deepStrictEqual(changedSinceShared(before, next.package!), { fields: ["soul"], skills: ["review"] })
      }),
    ),
  )
})
