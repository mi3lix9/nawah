import type { ApplyTemplateUpdate, BotId, ImportFile, TemplateEdits, TemplateId, TemplateRef } from "@nawah/contracts"
import { Effect, type Schema } from "effect"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { TemplateBots } from "../templates/TemplateBots.ts"
import { TemplateService } from "../templates/TemplateService.ts"
import { TemplateSharing } from "../templates/TemplateSharing.ts"

type ApplyUpdate = Schema.Struct<typeof ApplyTemplateUpdate>["Type"]

/** Bot templates and the gallery (specs/bot-model/SPEC.md §3, §4). */
export const templateHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const templates = yield* TemplateService
  const sharing = yield* TemplateSharing
  const made = yield* TemplateBots

  return {
    "templates.list": (p: Parameters<typeof templates.list>[1]) => templates.list(me, p),
    "templates.get": (p: { ref: TemplateRef }) => templates.get(me, p.ref),
    "templates.resolveGithub": (p: { link: string }) => templates.resolveGithub(me, p.link),
    "templates.import": (p: { text?: string; files?: ReadonlyArray<ImportFile> }) => templates.importFile(me, p),
    "templates.draft": (p: { botId: BotId; edits?: TemplateEdits; forPublic?: boolean }) =>
      sharing.draft(me, p.botId, p.edits ?? {}, p.forPublic ?? false),
    "templates.publish": (p: { botId: BotId; edits?: TemplateEdits; digest: string; listed: boolean }) =>
      sharing.publish(me, p.botId, p.edits ?? {}, p.digest, p.listed),
    "templates.unpublish": (p: { id: TemplateId }) => sharing.unpublish(me, p.id),
    "templates.unlist": (p: { id: TemplateId; unlisted: boolean; author?: boolean }) =>
      sharing.unlist(me, p.id, p.unlisted, p.author ?? false),
    "templates.updateFor": (p: { botId: BotId }) => made.updateFor(me, p.botId),
    "templates.applyUpdate": (p: ApplyUpdate) => made.applyUpdate(me, p.botId, p.digest, p.fields, p.skills),
  }
})
