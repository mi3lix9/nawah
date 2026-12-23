import { assert, describe, it } from "@effect/vitest"
import type { Bot, TemplateId, TemplatePage } from "@nawah/contracts"
import { importTemplate, readPackage } from "@nawah/templates"
import { Effect } from "effect"
import { layerFake } from "./fake/backend.ts"
import { FakeDb } from "./fake/db.ts"
import { type Call, NawahClient } from "./NawahClient.ts"
import { emptyStore, type Store } from "./store.ts"
import {
  ALL_TEMPLATES,
  canShareDraft,
  canUseTemplate,
  computerFits,
  importTemplateFile,
  isGithubLink,
  keepsOwnFolder,
  loadTemplate,
  loadTemplateDraft,
  loadTemplates,
  loadTemplateUpdate,
  maybePrivateSkill,
  newBotFromTemplate,
  resolveGithubTemplate,
  shareTemplate,
  suggestedParts,
  takeTemplateUpdate,
  templateBadge,
  templateDownload,
  templateFolder,
  templateIdOfLink,
  templateKey,
  templateLinkIn,
  templatePath,
  templateTakenDown,
  templateWarnings,
  withDraftAutomation,
  withDraftSkill,
} from "./templates.ts"

const ATLAS = "b_atlas" as Bot["id"]
const SWEEPER = {
  _tag: "github",
  repository: "cobusgreyling/grok-bot-templates",
  path: "templates/ci-sweeper",
} as const

const run = (body: (w: { db: FakeDb; call: Call }) => Effect.Effect<void, unknown>) => {
  const db = new FakeDb(() => 1_760_000_000_000)
  return Effect.gen(function* () {
    const { call } = yield* NawahClient
    yield* body({ db, call })
  }).pipe(Effect.provide(layerFake(db)))
}
const message = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(self), (e) => String((e as { message?: string }).message))

const makeSweeper = (db: FakeDb, call: Call, extra: Record<string, unknown> = {}) =>
  Effect.gen(function* () {
    const { create, displayName, chatMode } = newBotFromTemplate(yield* loadTemplate(call, SWEEPER), "Asia/Riyadh")
    return yield* call("bots.create", {
      connectorId: db.connectors[0]!.id,
      t3ProjectId: null,
      handle: "sweeper",
      displayName,
      replyIn: "mention",
      chatMode,
      runtimeMode: "approval-required",
      model: null,
      ...create,
      ...extra,
    })
  })

describe("Bot templates in the client", () => {
  it.effect("the gallery: tabs, search, categories and what each badge says", () =>
    run(({ db, call }) =>
      Effect.gen(function* () {
        const names = (page: TemplatePage) => page.templates.map((t) => t.name)
        const all = yield* loadTemplates(call, ALL_TEMPLATES)
        assert.deepStrictEqual(names(all).slice(0, 6), [
          "Assistant",
          "Coder",
          "Reviewer",
          "Writer",
          "Support Replies",
          "Deploy Helper",
        ])
        const by = (change: Partial<typeof ALL_TEMPLATES>) =>
          Effect.map(loadTemplates(call, { ...ALL_TEMPLATES, ...change }), names)
        assert.deepStrictEqual(yield* by({ query: " cobus sweeper " }), ["CI Sweeper"])
        assert.deepStrictEqual(yield* by({ category: "support" }), ["Support Replies"])
        assert.deepStrictEqual(yield* by({ tab: "mine" }), [])
        assert.deepStrictEqual(
          all.templates.map((t) => templateBadge(t.status)).filter((b, i, xs) => xs.indexOf(b) === i),
          ["nawah", "server", "community"],
        )
        db.templates.community = "off"
        const off = yield* loadTemplates(call, ALL_TEMPLATES)
        assert.deepStrictEqual([off.community.state, off.templates.length], ["off", 5])
        // A next page brings only what isn't there yet.
        const again = yield* loadTemplates(call, ALL_TEMPLATES, all)
        assert.strictEqual(new Set(again.templates.map((t) => templateKey(t.ref))).size, again.templates.length)
      }),
    ),
  )

  it.effect("links: one of this server, a GitHub one, and a template nobody checked", () =>
    run(({ call }) =>
      Effect.gen(function* () {
        const id = "tp_abc-_1" as TemplateId
        assert.strictEqual(templateIdOfLink(`https://nawah.example${templatePath(id)}?x=1`), id)
        for (const other of ["https://nawah.example/bots/b_1", "/bots/t/x", ""]) assert.isNull(templateIdOfLink(other))
        const said = `look: https://nawah.example${templatePath(id)}, nice`
        assert.strictEqual(templateLinkIn(said, ["https://nawah.example"]), id)
        assert.isNull(templateLinkIn(said, ["https://other.example"]))
        assert.deepStrictEqual(
          ["example/bots", "https://github.com/a/b/tree/main/c", "hello", "https://gitlab.com/a/b"].map(isGithubLink),
          [true, true, false, false],
        )
        const several = yield* resolveGithubTemplate(call, " https://github.com/example/bots ")
        assert.strictEqual(several.choices.length, 2)
        const { template } = yield* resolveGithubTemplate(call, several.choices[0]!.link)
        assert.strictEqual(templateBadge(template!.status), "not-checked")
        assert.isTrue(canUseTemplate(template!))
      }),
    ),
  )

  it.effect("New Bot from one: its content comes along, paused and in its own folder; the mode is mine", () =>
    run(({ db, call }) =>
      Effect.gen(function* () {
        const template = yield* loadTemplate(call, SWEEPER)
        const laptop = db.connectors[0]!
        assert.deepStrictEqual(
          [computerFits(template, laptop), computerFits(template, { capabilities: ["bot-recipes"] })],
          [true, false],
        )
        assert.strictEqual(newBotFromTemplate(template, "UTC").firstTask, "Sweep the runs of the last week")
        assert.include(yield* message(makeSweeper(db, call, { t3ProjectId: "t3p_nawah" })), "own folder")
        const bot = yield* makeSweeper(db, call)
        assert.deepStrictEqual(
          [bot.instructions, bot.runtimeMode, bot.recipeVersion, keepsOwnFolder(bot), templateTakenDown(bot)],
          [template.package.instructions, "approval-required", 1, true, false],
        )
        const [automation] = yield* call("automations.list", { botId: bot.id })
        assert.deepStrictEqual([automation!.enabled, automation!.timeZone], [false, "Asia/Riyadh"])
        const move = { botId: bot.id, connectorId: laptop.id, t3ProjectId: "t3p_nawah" as never }
        assert.include(yield* message(call("bots.move", move)), "own folder")

        db.templates.takeDown(SWEEPER)
        assert.isTrue(templateTakenDown(db.bots.get(bot.id)!))
        assert.include(yield* message(makeSweeper(db, call, { handle: "again" })), "taken down")
      }),
    ),
  )

  it.effect("sharing: skills are off until they are picked, and what was shown is what is shared", () =>
    run(({ db, call }) =>
      Effect.gen(function* () {
        yield* call("bots.update", { botId: ATLAS, instructions: "Sort things." })
        const first = yield* loadTemplateDraft(call, ATLAS)
        assert.deepStrictEqual(
          first.skills.map((s) => [s.name, s.included, maybePrivateSkill(s)]),
          [
            ["review", false, false],
            ["code-review", false, true],
            ["deploy", false, false],
            ["diagnose", false, true],
          ],
        )
        let edits = withDraftSkill(withDraftSkill({}, "review", true), "deploy", true)
        edits = withDraftSkill(edits, "deploy", false)
        for (const automation of first.automations) edits = withDraftAutomation(edits, first, automation.id, false)
        const draft = yield* loadTemplateDraft(call, ATLAS, edits)
        assert.deepStrictEqual([draft.package!.skills.map((s) => s.name), draft.package!.automations], [["review"], []])
        assert.isTrue(canShareDraft(draft))
        const shown = { ...draft, digest: draft.digest! }
        const shared = yield* shareTemplate(call, ATLAS, shown, edits, false)
        assert.deepStrictEqual([shared.version, shared.listed], [1, false])
        const mine = yield* loadTemplates(call, { ...ALL_TEMPLATES, tab: "mine" })
        assert.strictEqual(templateBadge(mine.templates[0]!.status), "link-only")

        yield* call("bots.update", { botId: ATLAS, instructions: "Sort all things." })
        assert.include(yield* message(shareTemplate(call, ATLAS, shown, edits, true)), "has changed")
        yield* call("bots.update", { botId: ATLAS, instructions: `ghp_${"x7Kd92LmQz41RtVb83"}${"NcWp05YhGs6JfEuAo2"}` })
        const secret = yield* loadTemplateDraft(call, ATLAS, edits)
        assert.isFalse(canShareDraft(secret))
        yield* call("templates.unpublish", { id: shared.id })
        assert.isNull((yield* loadTemplateDraft(call, ATLAS)).shared)
      }),
    ),
  )

  it.effect("a file and a folder read back as the same template", () =>
    run(({ call }) =>
      Effect.gen(function* () {
        const { package: pkg, digest } = yield* loadTemplate(call, SWEEPER)
        const file = templateDownload(pkg)
        assert.strictEqual(file.name, "ci-sweeper.nawah-bot.json")
        const { template } = yield* importTemplateFile(call, file.text)
        assert.deepStrictEqual([template!.digest, templateBadge(template!.status)], [digest, "not-checked"])
        const folder = templateFolder(pkg)
        assert.strictEqual(readPackage(folder.files).digest, digest)
        assert.strictEqual(importTemplate(folder.files).digest, digest)
        const bad = yield* importTemplateFile(call, "nothing")
        assert.deepStrictEqual([bad.template, bad.findings.length > 0], [null, true])
        assert.strictEqual(templateWarnings(bad.findings).length, 0)
      }),
    ),
  )

  it.effect("an update suggests only what I didn't change, and takes only what I pick", () =>
    run(({ db, call }) =>
      Effect.gen(function* () {
        const bot = yield* makeSweeper(db, call)
        assert.isNull(yield* loadTemplateUpdate(call, bot.id))
        yield* call("bots.update", { botId: bot.id, soul: "Mine" })
        db.templates.release(SWEEPER, {
          name: "CI Sweeper 2",
          soul: "Theirs",
          instructions: "New",
          automations: [{ name: "Evening", prompt: "Sweep", when: { _tag: "interval", minutes: 60 } }],
        })
        const update = (yield* loadTemplateUpdate(call, bot.id))!
        const parts = suggestedParts(update)
        assert.deepStrictEqual(parts, { fields: ["instructions", "automations"], skills: [] })
        const store: Store = { ...emptyStore, bots: [{ bot, status: db.botStatus.get(bot.id)! }] }
        const after = (yield* takeTemplateUpdate(call, bot.id, update, parts))(store).bots[0]!.bot
        assert.deepStrictEqual(
          [after.soul, after.instructions, after.displayName, after.recipeVersion],
          ["Mine", "New", "CI Sweeper", 3],
        )
        const automations = yield* call("automations.list", { botId: bot.id })
        assert.deepStrictEqual(
          automations.map((a) => [a.name, a.enabled]),
          [
            ["Morning sweep", false],
            ["Evening", false],
          ],
        )
        assert.isNull(yield* loadTemplateUpdate(call, bot.id))
      }),
    ),
  )
})
