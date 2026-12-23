import { Effect, Schema } from "effect"
import { AutomationId, MAX_PROMPT_LENGTH } from "./agents.ts"
import { ChatMode, Instructions, SkillPlace, Soul } from "./bot.ts"
import {
  BotTemplatePackage,
  MAX_TEMPLATE_AUTOMATIONS,
  MAX_TEMPLATE_BYTES,
  MAX_TEMPLATE_CONNECT,
  MAX_TEMPLATE_FILES,
  MAX_TEMPLATE_SKILLS,
  TemplateAuthor,
  TemplateAutomation,
  TemplateCategory,
  TemplateConnect,
  TemplateDigest,
  TemplateFinding,
  TemplateSkillName,
} from "./botTemplate.ts"
import { BotId, Millis } from "./ids.ts"
import { TemplateBlock, TemplateId, TemplateRef } from "./templateRef.ts"

// Bot templates in Nawah (specs/bot-model/SPEC.md §3, "In Nawah"): the payloads of `templates.*`.

/** Templates one person may have shared at once. */
export const MAX_TEMPLATES_PER_PERSON = 50
/** A package as JSON, its photo in base64. */
export const MAX_TEMPLATE_TEXT = 2 * MAX_TEMPLATE_BYTES

// ---- the gallery -------------------------------------------------------------------------------------------

/** Where a template comes from, for its badge. */
export const TemplateOrigin = Schema.Literals([
  "nawah",
  /** Shared on this server. */
  "server",
  /** Found by its GitHub topic. */
  "community",
  /** Converted from another open catalogue. */
  "catalogue",
  /** A GitHub link that isn't in the public gallery. */
  "github",
  "file",
])
export type TemplateOrigin = typeof TemplateOrigin.Type

/** What is known about a template, spelled out so no screen has to guess from what is missing. */
export const TemplateStatus = Schema.Struct({
  origin: TemplateOrigin,
  /** false: "Not checked". Exactly this content isn't in a gallery, so only the scan right now has looked at it. */
  checked: Schema.Boolean,
  /** Shown in a gallery: this server's or the public one. A server template that isn't is "Anyone with the link". */
  listed: Schema.Boolean,
  /** A server admin took it out of this server's gallery; its author can't put it back. */
  delisted: Schema.Boolean,
  /** Taken down by the public gallery: no Bot can be made from it. */
  blocked: Schema.NullOr(TemplateBlock),
  /** I shared it. */
  mine: Schema.Boolean,
  /** I may take it out of this server's gallery (`templates.unlist`). */
  canUnlist: Schema.Boolean,
})
export type TemplateStatus = typeof TemplateStatus.Type

const listing = {
  ref: TemplateRef,
  digest: TemplateDigest,
  status: TemplateStatus,
  /** The folder on GitHub at the commit it was read at; null for the others. */
  url: Schema.NullOr(Schema.String),
  /** null when nobody counts them. */
  stars: Schema.NullOr(Schema.Int),
  /** null when nobody knows (a file, an unlisted GitHub link, Nawah's own). */
  updatedAt: Schema.NullOr(Millis),
}

export const TemplateListing = Schema.Struct({
  ...listing,
  name: Schema.String,
  description: Schema.String,
  category: Schema.String,
  author: Schema.NullOr(TemplateAuthor),
  license: Schema.NullOr(Schema.String),
  /** How many things the scan warns about. */
  warnings: Schema.Int,
})
export type TemplateListing = typeof TemplateListing.Type

/** The gallery's tabs. `mine`: everything I shared here, listed or not. */
export const TemplateTab = Schema.Literals(["all", "nawah", "server", "community", "mine"])
export type TemplateTab = typeof TemplateTab.Type
export const TemplateSort = Schema.Literals(["stars", "newest"])
export type TemplateSort = typeof TemplateSort.Type

export const TemplatePage = Schema.Struct({
  templates: Schema.Array(TemplateListing),
  /** For the next page; null on the last one. */
  next: Schema.NullOr(Schema.String),
  community: Schema.Struct({
    /** `off`: this server doesn't show it. `waiting`: it hasn't been read yet. */
    state: Schema.Literals(["on", "off", "waiting"]),
    /** When its content was last read; it can be older than an hour while GitHub can't be reached. */
    updatedAt: Schema.NullOr(Millis),
  }),
})
export type TemplatePage = typeof TemplatePage.Type

/** One template, whole: everything a Bot made from it gets. Its text is untrusted: show it as text. */
export const TemplatePreview = Schema.Struct({
  ...listing,
  /** Has skills, so its Bot needs its own folder and a computer with `CAPABILITY_BOT_SKILLS`. */
  needsOwnFolder: Schema.Boolean,
  version: Schema.NullOr(Schema.Int),
  commit: Schema.NullOr(Schema.String),
  package: BotTemplatePackage,
  findings: Schema.Array(TemplateFinding),
})
export type TemplatePreview = typeof TemplatePreview.Type

/** What a GitHub link leads to: a template, or several to choose from. */
export const GithubTemplates = Schema.Struct({
  template: Schema.NullOr(TemplatePreview),
  /** The folders with a template when there is more than one; `link` opens one with `templates.resolveGithub`. */
  choices: Schema.Array(Schema.Struct({ path: Schema.String, link: Schema.String })),
  /** Why there is no template although one was found. */
  findings: Schema.Array(TemplateFinding),
})
export type GithubTemplates = typeof GithubTemplates.Type

/** What was read from a file: `template` is null when it can't be used, and `findings` say why. */
export const ImportedTemplate = Schema.Struct({
  template: Schema.NullOr(TemplatePreview),
  findings: Schema.Array(TemplateFinding),
})
export type ImportedTemplate = typeof ImportedTemplate.Type

/** One file of a template's folder; `base64` for the photo. */
export const ImportFile = Schema.Struct({
  path: Schema.String.check(Schema.isMaxLength(300)),
  text: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(MAX_TEMPLATE_TEXT))),
  base64: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(MAX_TEMPLATE_TEXT))),
})
export type ImportFile = typeof ImportFile.Type
export const ImportFiles = Schema.Array(ImportFile).check(Schema.isMaxLength(4 * MAX_TEMPLATE_FILES))

/** In `bots.create`: exactly the content that was previewed. */
export const NewBotTemplate = Schema.Struct({
  ref: TemplateRef,
  digest: TemplateDigest,
  /** The IANA zone its automations run in, once they are turned on; left out: UTC. */
  timeZone: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))),
})
export type NewBotTemplate = typeof NewBotTemplate.Type

// ---- sharing -----------------------------------------------------------------------------------------------

/** What the owner changes in the template before sharing it; the Bot itself stays. A key left out keeps the draft's. */
export const TemplateEdits = Schema.Struct({
  name: Schema.optionalKey(BotTemplatePackage.fields.name),
  description: Schema.optionalKey(BotTemplatePackage.fields.description),
  category: Schema.optionalKey(TemplateCategory),
  license: Schema.optionalKey(BotTemplatePackage.fields.license),
  licenseText: Schema.optionalKey(BotTemplatePackage.fields.licenseText),
  author: Schema.optionalKey(Schema.NullOr(TemplateAuthor)),
  /** Left out: with the Bot's photo. */
  photo: Schema.optionalKey(Schema.Boolean),
  soul: Schema.optionalKey(Soul),
  instructions: Schema.optionalKey(Instructions),
  chatMode: Schema.optionalKey(ChatMode),
  /** The skills to share, by name. Left out: none, since a skill may hold something private. */
  skills: Schema.optionalKey(Schema.Array(TemplateSkillName).check(Schema.isMaxLength(MAX_TEMPLATE_SKILLS))),
  /** The automations to share. Left out: every one that can be. */
  automations: Schema.optionalKey(Schema.Array(AutomationId).check(Schema.isMaxLength(MAX_TEMPLATE_AUTOMATIONS))),
  connect: Schema.optionalKey(Schema.Array(TemplateConnect).check(Schema.isMaxLength(MAX_TEMPLATE_CONNECT))),
  firstTask: Schema.optionalKey(
    Schema.NullOr(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_PROMPT_LENGTH))),
  ),
})
export type TemplateEdits = typeof TemplateEdits.Type

export const DraftSkill = Schema.Struct({
  name: Schema.String,
  description: Schema.NullOr(Schema.String),
  /** null: the computer didn't say; treat it like `computer`. */
  place: Schema.NullOr(SkillPlace),
  included: Schema.Boolean,
  /** Why it can't be shared; null when it can. */
  problem: Schema.NullOr(Schema.String),
  /** Files left out of an included skill: links, hidden ones and ones that aren't text. */
  leftOut: Schema.Array(Schema.String),
})
export type DraftSkill = typeof DraftSkill.Type

export const DraftAutomation = Schema.Struct({
  id: AutomationId,
  name: Schema.String,
  included: Schema.Boolean,
  /** `place`: it waits for a Group, a Connection or a webhook, which a template can't have. `past`: its time is over. */
  problem: Schema.NullOr(Schema.Literals(["place", "past"])),
})
export type DraftAutomation = typeof DraftAutomation.Type

/** A server template as its author has it. */
export const SharedTemplate = Schema.Struct({
  id: TemplateId,
  version: Schema.Int,
  digest: TemplateDigest,
  listed: Schema.Boolean,
  delisted: Schema.Boolean,
  updatedAt: Millis,
})
export type SharedTemplate = typeof SharedTemplate.Type

export const TemplateDraft = Schema.Struct({
  /** As it would be shared; null when it can't be put together (the findings say why). */
  package: Schema.NullOr(BotTemplatePackage),
  /** Send it back with `templates.publish`: what was shown is what is shared. */
  digest: Schema.NullOr(TemplateDigest),
  /** With an `error` it can't be shared. */
  findings: Schema.Array(TemplateFinding),
  skills: Schema.Array(DraftSkill),
  /** `offline`, `outdated` (update nawah-connector): the computer's skills are missing from the list. */
  computer: Schema.Literals(["ready", "offline", "outdated"]),
  automations: Schema.Array(DraftAutomation),
  /** The template this Bot was already shared as; sharing again adds a version to it. */
  shared: Schema.NullOr(SharedTemplate),
})
export type TemplateDraft = typeof TemplateDraft.Type

// ---- updates -----------------------------------------------------------------------------------------------

/** The parts of a Bot an update can change. A template's other parts (its description, licence…) only describe it. */
export const UPDATE_FIELDS = ["name", "photo", "soul", "instructions", "chatMode", "automations"] as const
export const UpdateField = Schema.Literals(UPDATE_FIELDS)
export type UpdateField = typeof UpdateField.Type

/** One part that is different in the newer version. `from` is what the Bot was made with, `now` what it has. */
export const TemplateTextChange = Schema.Struct({
  field: Schema.Literals(["name", "soul", "instructions", "chatMode"]),
  from: Schema.NullOr(Schema.String),
  to: Schema.NullOr(Schema.String),
  now: Schema.String,
  /** The owner changed it since: taking the update replaces their words. */
  edited: Schema.Boolean,
})
export type TemplateTextChange = typeof TemplateTextChange.Type

export const TemplateSkillChange = Schema.Struct({
  name: TemplateSkillName,
  change: Schema.Literals(["added", "changed", "removed"]),
  /** An earlier update to it wasn't taken, so the Bot has another version than `from`. */
  edited: Schema.Boolean,
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      /** null: the file is new. */
      from: Schema.NullOr(Schema.String),
      /** null: the file is gone. */
      to: Schema.NullOr(Schema.String),
    }),
  ),
})
export type TemplateSkillChange = typeof TemplateSkillChange.Type

export const TemplateUpdate = Schema.Struct({
  /** The newer version, whole. */
  template: TemplatePreview,
  texts: Schema.Array(TemplateTextChange),
  photo: Schema.Boolean,
  skills: Schema.Array(TemplateSkillChange),
  automations: Schema.Array(
    Schema.Struct({
      change: Schema.Literals(["added", "changed", "removed"]),
      automation: TemplateAutomation,
      /**
       * The owner changed or deleted the one they have. Taking a change then adds the new one beside it; otherwise it
       * replaces it. Either way it arrives paused. A removed one is never deleted.
       */
      edited: Schema.Boolean,
    }),
  ),
  /** What it now needs connected, when that changed. */
  connect: Schema.NullOr(Schema.Array(TemplateConnect)),
})
export type TemplateUpdate = typeof TemplateUpdate.Type

/** The payload of `templates.applyUpdate`: only what is named here changes. */
export const ApplyTemplateUpdate = {
  botId: BotId,
  /** The version that was shown. */
  digest: TemplateDigest,
  fields: Schema.Array(UpdateField).check(Schema.isMaxLength(UPDATE_FIELDS.length)),
  skills: Schema.Array(TemplateSkillName)
    .check(Schema.isMaxLength(2 * MAX_TEMPLATE_SKILLS))
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
}
