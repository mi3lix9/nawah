import {
  type AgainstRules,
  type AutomationDraft,
  type Bot,
  type BotId,
  type BotTemplatePackage,
  Conflict,
  type Forbidden,
  Invalid,
  type NewBotTemplate,
  type NotFound,
  type PersonId,
  type RateLimited,
  type TemplateAutomation,
  type TemplateTextChange,
  type TemplateUpdate,
  type UpdateField,
} from "@nawah/contracts"
import { checkPackage, takeSkills, templateChanges } from "@nawah/templates"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { AutomationService, knownZone } from "../automations/AutomationService.ts"
import { BotService, type NewBot } from "../bots/BotService.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { AccountPhotos } from "../people/AccountPhotos.ts"
import { WordFilter } from "../safety/WordFilter.ts"
import { readPackageRow, readSkillsRow, readSource } from "./source.ts"
import { TemplateService } from "./TemplateService.ts"

/** Bots made from templates, and their updates (specs/bot-model/SPEC.md §3). */
export class TemplateBots extends Context.Service<
  TemplateBots,
  {
    /** Exactly the content that was previewed. Its automations are paused; mode, model and access are the new owner's. */
    readonly create: (
      me: PersonId,
      input: Omit<NewBot, "template"> & { readonly template: NewBotTemplate },
    ) => Effect.Effect<Bot, NotFound | Forbidden | Conflict | Invalid | RateLimited | AgainstRules>
    readonly updateFor: (
      me: PersonId,
      botId: BotId,
    ) => Effect.Effect<TemplateUpdate | null, NotFound | Forbidden | Invalid | RateLimited>
    readonly applyUpdate: (
      me: PersonId,
      botId: BotId,
      digest: string,
      fields: ReadonlyArray<UpdateField>,
      skills: ReadonlyArray<string>,
    ) => Effect.Effect<Bot, NotFound | Forbidden | Conflict | Invalid | RateLimited | AgainstRules>
  }
>()("@nawah/server/templates/TemplateBots") {
  static readonly layer = Layer.effect(
    TemplateBots,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const filter = yield* WordFilter
      const templates = yield* TemplateService
      const bots = yield* BotService
      const automations = yield* AutomationService
      const connectors = yield* ConnectorService
      const photos = yield* AccountPhotos

      /** A Bot with no place to post yet keeps the run to itself: it is paused anyway. */
      const automationDraft = Effect.fnUntraced(function* (botId: BotId, one: TemplateAutomation, timeZone: string) {
        const target = yield* automations
          .defaultTarget(botId)
          .pipe(Effect.orElseSucceed(() => ({ _tag: "quiet" as const })))
        return {
          ...one,
          enabled: false,
          target,
          activeHours: null,
          timeZone,
          thread: one.when._tag === "check-in" ? "fresh" : "continue",
          skipIfNothingNew: true,
        } satisfies AutomationDraft
      })

      const setPhoto = (me: PersonId, botId: BotId, pkg: BotTemplatePackage) =>
        pkg.photo === null
          ? Effect.void
          : photos
              .setBot(me, botId, { contentType: pkg.photo.mediaType, data: pkg.photo.data })
              // A server without a photo bucket has Bots without photos.
              .pipe(Effect.ignore)

      const create: TemplateBots["Service"]["create"] = Effect.fn("TemplateBots.create")(function* (me, input) {
        const { template, ...own } = input
        const { timeZone = "UTC" } = template
        if (own.soul !== undefined || own.instructions !== undefined)
          return yield* new Invalid({
            message: "The soul and the instructions come from the template: change them after",
          })
        if (!knownZone(timeZone)) return yield* new Invalid({ message: "That isn't a time zone" })
        const found = yield* templates.exact(me, template.ref, template.digest)
        const pkg = found.package
        if (pkg.skills.length > 0) yield* connectors.requireSkills(me, own.connectorId, own.t3ProjectId)
        const { id } = yield* bots.create(me, {
          ...own,
          soul: pkg.soul,
          instructions: pkg.instructions,
          chatMode: own.chatMode ?? pkg.chatMode ?? undefined,
          template: found,
        })
        for (const one of pkg.automations)
          yield* automations.save(me, id, null, yield* automationDraft(id, one, timeZone))
        if (!own.avatar) yield* setPhoto(me, id, pkg)
        return yield* bots.announce(id)
      })

      /** The Bot, and what it has from its template; null: it was made without one. */
      const madeFrom = Effect.fnUntraced(function* (me: PersonId, botId: BotId) {
        const bot = yield* bots.requireOwner(me, botId)
        const [row] = yield* sql<{ source: string; package: string; skills: string }>`
          SELECT template_source::text AS source, template_package::text AS package, template_skills::text AS skills
          FROM bots WHERE id = ${botId} AND template_source IS NOT NULL`.pipe(Effect.orDie)
        if (!row) return null
        return {
          bot,
          source: readSource(row.source),
          from: readPackageRow(row.package),
          has: { skills: readSkillsRow(row.skills), automations: yield* automations.list(me, botId) },
        }
      })

      const updateFor = Effect.fn("TemplateBots.updateFor")(function* (me: PersonId, botId: BotId) {
        const made = yield* madeFrom(me, botId)
        if (made === null) return null
        const template = yield* templates.latest(me, made.source)
        if (template === null) return null
        const changes = templateChanges(made.bot, made.has, made.from, template.package)
        if (changes === null) return null
        const automations = changes.automations.map(({ mine: _, ...change }) => change)
        return { template, ...changes, automations }
      })

      const applyUpdate = Effect.fn("TemplateBots.applyUpdate")(function* (
        me: PersonId,
        botId: BotId,
        digest: string,
        fields: ReadonlyArray<UpdateField>,
        chosen: ReadonlyArray<string>,
      ) {
        const made = yield* madeFrom(me, botId)
        if (made === null) return yield* new Invalid({ message: "This Bot wasn't made from a template" })
        const { bot, source, from, has } = made
        const next = yield* templates.shown(me, source, digest)
        const changes = templateChanges(bot, has, from, next.package)
        if (changes === null) return yield* new Invalid({ message: "There is nothing new in it for this Bot" })
        const take = (field: TemplateTextChange["field"]) =>
          fields.includes(field) ? (changes.texts.find((change) => change.field === field)?.to ?? null) : null

        const taken = changes.skills.filter((change) => chosen.includes(change.name)).map((change) => change.name)
        const skills = takeSkills(has.skills, next.package, taken)
        if (taken.length > 0 && skills.length > 0) {
          yield* connectors.requireSkills(me, bot.connectorId, bot.t3ProjectId)
          // Some old and some new ones together have a template's limits too.
          if (checkPackage({ ...next.package, photo: null, skills }).package === null)
            return yield* new Invalid({ message: "The Bot would have too many skills. Take them all, or fewer." })
        }

        const [name, soul, instructions, chatMode] = [
          take("name"),
          take("soul"),
          take("instructions"),
          take("chatMode"),
        ]
        if (name !== null) yield* filter.check([name])
        const recipe = soul !== null || instructions !== null || taken.length > 0
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const rows = yield* sql`
                UPDATE bots SET soul = COALESCE(${soul}, soul), instructions = COALESCE(${instructions}, instructions),
                  chat_mode = COALESCE(${chatMode}, chat_mode), recipe_version = recipe_version + ${recipe ? 1 : 0},
                  template_skills = ${JSON.stringify(skills)}::jsonb, template_source = ${JSON.stringify(next.source)}::jsonb,
                  template_package = ${JSON.stringify(next.package)}::jsonb
                WHERE id = ${botId} AND template_source ->> 'digest' = ${source.digest}
                  -- What the owner wrote in the meantime isn't what they saw replaced.
                  AND (${soul}::text IS NULL OR soul = ${bot.soul})
                  AND (${instructions}::text IS NULL OR instructions = ${bot.instructions})
                RETURNING id`
              if (rows.length === 0)
                return yield* new Conflict({ message: "The Bot changed in the meantime. Look at the update again." })
              if (name !== null) yield* sql`UPDATE accounts SET display_name = ${name} WHERE id = ${botId}`
              // Past the most a Bot may have, this refuses, and nothing of the update is taken.
              if (fields.includes("automations"))
                for (const { change, automation, mine } of changes.automations) {
                  if (change === "removed") continue
                  // It says something new, so it waits for the owner again. One they changed themselves stays beside it.
                  const draft = mine
                    ? { ...mine, ...automation, enabled: false }
                    : yield* automationDraft(botId, automation, has.automations[0]?.timeZone ?? "UTC")
                  yield* automations.saveQuietly(me, botId, mine?.id ?? null, draft)
                }
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* automations.announce(botId)
        if (fields.includes("photo") && changes.photo) yield* setPhoto(me, botId, next.package)
        return yield* bots.announce(botId)
      })

      return TemplateBots.of({ create, updateFor, applyUpdate })
    }),
  )
}
