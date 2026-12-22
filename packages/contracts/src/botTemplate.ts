import { Option, Schema } from "effect"
import { AutomationTrigger, MAX_PROMPT_LENGTH } from "./agents.ts"
import { ChatMode, Instructions, Soul } from "./bot.ts"
import { Millis } from "./ids.ts"

// Bot templates people share (specs/bot-model/SPEC.md §3 and §4): a folder with `nawah-bot.json` and text files.
//   Manifest  what the author writes; text lives in files beside it.
//   Package   the manifest with every file inlined: what is shown, digested, stored and made into a Bot.
//   Index     the public gallery's list, published by packages/registry.
// The code that reads, checks and compares them is packages/templates. The built-in starting points of New Bot
// (`BotTemplate`, `BOT_TEMPLATES` in bot.ts) are something else.

// ---- limits ------------------------------------------------------------------------------------------------

export const TEMPLATE_MANIFEST_FILE = "nawah-bot.json"
export const MAX_TEMPLATE_FILES = 40
export const MAX_TEMPLATE_FILE_BYTES = 256 * 1024
export const MAX_TEMPLATE_PHOTO_BYTES = 512 * 1024
/** Every file of the template together, the photo too. */
export const MAX_TEMPLATE_BYTES = 1024 * 1024
export const MAX_TEMPLATE_SKILLS = 20
export const MAX_TEMPLATE_AUTOMATIONS = 10
export const MAX_TEMPLATE_CONNECT = 20

// ---- paths -------------------------------------------------------------------------------------------------

/** Control characters, zero-width characters and direction marks: a path that has one doesn't read as what it is. */
// oxlint-disable-next-line no-control-regex
const UNREADABLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i

/**
 * Why a path isn't allowed in a template, or null when it is. A path is relative with `/` between its parts, and must
 * mean the same file on Linux, macOS and Windows: skill files are written to the owner's computer.
 */
export const templatePathProblem = (path: string): string | null => {
  if (path === "") return "is empty"
  if (path.length > 200) return "is longer than 200 characters"
  if (UNREADABLE.test(path)) return "has a control or hidden character"
  if (path.includes("\\")) return "has a backslash"
  if (path.startsWith("/")) return "is absolute"
  if (/^[A-Za-z]:/.test(path)) return "starts with a drive letter"
  for (const part of path.split("/")) {
    if (part === "") return "has an empty part"
    if (part === "." || part === "..") return `has a "${part}" part`
    if (/[<>:"|?*]/.test(part) || part.endsWith(".") || part.endsWith(" ") || WINDOWS_DEVICE.test(part))
      return "isn't a valid name on every computer"
  }
  return null
}

export const TemplatePath = Schema.String.check(
  Schema.makeFilter((path: string) => {
    const problem = templatePathProblem(path)
    return problem === null ? undefined : `The path ${problem}`
  }),
)

// ---- shared parts ------------------------------------------------------------------------------------------

const text = (max: number) => Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max))

/** `https` only: these links are shown to people who don't know the author. */
export const TemplateUrl = Schema.String.check(Schema.isMaxLength(300), Schema.isPattern(/^https:\/\/[^\s"'<>\\]+$/))

export const TemplateAuthor = Schema.Struct({ name: text(80), url: Schema.optionalKey(TemplateUrl) })
export type TemplateAuthor = typeof TemplateAuthor.Type

/** The categories the gallery offers. Another category is allowed, so an older app can still read a newer template. */
export const TEMPLATE_CATEGORIES = [
  "assistant",
  "engineering",
  "product",
  "research",
  "writing",
  "marketing",
  "sales",
  "support",
  "operations",
  "finance",
  "legal",
  "personal",
  "bots",
] as const
export const TemplateCategory = Schema.String.check(
  Schema.isMaxLength(40),
  Schema.isPattern(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/),
)

const [once, weekly, interval, checkIn] = AutomationTrigger.members
/** The triggers that need no room, Connection or webhook. */
export const TemplateTrigger = Schema.Union([once, weekly, interval, checkIn])
export type TemplateTrigger = typeof TemplateTrigger.Type

export const TemplateAutomation = Schema.Struct({
  name: text(60),
  prompt: text(MAX_PROMPT_LENGTH),
  when: TemplateTrigger,
})
export type TemplateAutomation = typeof TemplateAutomation.Type

/** An app or service the new owner connects themselves. A template never carries an account or an address. */
export const TemplateConnect = Schema.Struct({ name: text(60), why: text(300) })
export type TemplateConnect = typeof TemplateConnect.Type

/** A skill's name is its folder's name: lower-case letters, digits and dashes. */
export const TemplateSkillName = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.isPattern(/^[a-z0-9]+(-[a-z0-9]+)*$/),
)

/** An SPDX name such as `MIT` or `Apache-2.0`. */
const LicenseName = Schema.String.check(Schema.isMaxLength(64), Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9.+\- ()]*$/))

const common = {
  schema: Schema.Literal(1),
  name: text(60),
  description: text(300),
  category: TemplateCategory,
}

// ---- manifest ----------------------------------------------------------------------------------------------

/** `nawah-bot.json`. Unknown keys are ignored. */
export const BotTemplateManifest = Schema.Struct({
  ...common,
  /** Needed to be listed in the public gallery. */
  license: Schema.optionalKey(LicenseName),
  author: Schema.optionalKey(TemplateAuthor),
  /** PNG, JPEG or WebP. */
  photo: Schema.optionalKey(TemplatePath),
  soul: Schema.optionalKey(TemplatePath),
  instructions: Schema.optionalKey(TemplatePath),
  chatMode: Schema.optionalKey(ChatMode),
  /** Folders, each with a SKILL.md. */
  skills: Schema.optionalKey(Schema.Array(TemplatePath).check(Schema.isMaxLength(MAX_TEMPLATE_SKILLS))),
  automations: Schema.optionalKey(Schema.Array(TemplateAutomation).check(Schema.isMaxLength(MAX_TEMPLATE_AUTOMATIONS))),
  connect: Schema.optionalKey(Schema.Array(TemplateConnect).check(Schema.isMaxLength(MAX_TEMPLATE_CONNECT))),
  firstTask: Schema.optionalKey(text(MAX_PROMPT_LENGTH)),
})
export type BotTemplateManifest = typeof BotTemplateManifest.Type

// ---- package -----------------------------------------------------------------------------------------------

export const TemplateSkillFile = Schema.Struct({
  /** Inside the skill's folder, e.g. `SKILL.md` or `references/labels.md`. */
  path: TemplatePath,
  text: Schema.String.check(Schema.isMaxLength(MAX_TEMPLATE_FILE_BYTES)),
})
export type TemplateSkillFile = typeof TemplateSkillFile.Type

export const TemplateSkill = Schema.Struct({
  name: TemplateSkillName,
  files: Schema.Array(TemplateSkillFile).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_TEMPLATE_FILES)),
})
export type TemplateSkill = typeof TemplateSkill.Type

export const TemplatePhoto = Schema.Struct({
  mediaType: Schema.Literals(["image/png", "image/jpeg", "image/webp"]),
  /** Base64. */
  data: Schema.String.check(Schema.isMaxLength(Math.ceil(MAX_TEMPLATE_PHOTO_BYTES / 3) * 4)),
})
export type TemplatePhoto = typeof TemplatePhoto.Type

/** A template with all its text inlined: exactly what the preview shows and the new Bot gets. */
export const BotTemplatePackage = Schema.Struct({
  ...common,
  license: Schema.NullOr(LicenseName),
  /** The LICENSE file beside the manifest: most licences ask for their text to travel with the work. */
  licenseText: Schema.NullOr(Schema.String.check(Schema.isMaxLength(MAX_TEMPLATE_FILE_BYTES))),
  author: Schema.NullOr(TemplateAuthor),
  photo: Schema.NullOr(TemplatePhoto),
  soul: Soul,
  instructions: Instructions,
  chatMode: Schema.NullOr(ChatMode),
  /** Sorted by name, and each skill's files by path. */
  skills: Schema.Array(TemplateSkill).check(Schema.isMaxLength(MAX_TEMPLATE_SKILLS)),
  automations: Schema.Array(TemplateAutomation).check(Schema.isMaxLength(MAX_TEMPLATE_AUTOMATIONS)),
  connect: Schema.Array(TemplateConnect).check(Schema.isMaxLength(MAX_TEMPLATE_CONNECT)),
  firstTask: Schema.NullOr(text(MAX_PROMPT_LENGTH)),
})
export type BotTemplatePackage = typeof BotTemplatePackage.Type

/** SHA-256 of a package in lower-case hex (`digestPackage` in packages/templates says what it covers). */
export const TemplateDigest = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/))

// ---- findings ----------------------------------------------------------------------------------------------

/** What a finding is about, for translating it. A newer publisher may send one that isn't here: show `message`. */
export const TEMPLATE_FINDING_RULES = [
  // Errors: the template can't be used or listed.
  "manifest",
  "field",
  "missing-file",
  "file-type",
  "path",
  "link",
  "too-large",
  "too-many",
  "license",
  "secret",
  // Warnings: the reader should look.
  "unknown-field",
  "category",
  "hidden-file",
  "skill-description",
  "script",
  "skill-permissions",
  "pipe-to-shell",
  "hidden-text",
  "hides-from-owner",
] as const
export type TemplateFindingRule = (typeof TEMPLATE_FINDING_RULES)[number]

export const TemplateFinding = Schema.Struct({
  level: Schema.Literals(["error", "warning"]),
  rule: Schema.String,
  /** One English sentence. Never contains the secret it is about. */
  message: Schema.String,
  /** Path in the template's folder; null when it is about the template as a whole. */
  file: Schema.NullOr(Schema.String),
  /** Counts from 1. */
  line: Schema.NullOr(Schema.Int),
  /** The key in nawah-bot.json, e.g. `automations[0].when`. */
  field: Schema.NullOr(Schema.String),
})
export type TemplateFinding = typeof TemplateFinding.Type

// ---- the public gallery's index ----------------------------------------------------------------------------

/** `owner/name` on GitHub. */
export const GithubRepository = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/),
)
export const GithubCommit = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/))

export const TemplateSource = Schema.Literals([
  /** Made by Nawah. */
  "nawah",
  /** Found by its GitHub topic. */
  "community",
  /** Converted from another open catalogue. */
  "catalogue",
])
export type TemplateSource = typeof TemplateSource.Type

export const TemplateIndexEntry = Schema.Struct({
  repository: GithubRepository,
  /** The template's folder in the repository; "" for its root. */
  path: Schema.String,
  commit: GithubCommit,
  /** The folder on GitHub at that commit. */
  url: TemplateUrl,
  /** The package is at `packages/<digest>.json` beside the index. */
  digest: TemplateDigest,
  name: Schema.String,
  description: Schema.String,
  category: Schema.String,
  author: Schema.NullOr(TemplateAuthor),
  license: Schema.String,
  /** null when nobody counts them (Nawah's own and catalogue templates). */
  stars: Schema.NullOr(Schema.Int),
  /** When the template's content last changed, as far as the job saw. */
  updatedAt: Millis,
  warnings: Schema.Array(TemplateFinding),
  source: TemplateSource,
})
export type TemplateIndexEntry = typeof TemplateIndexEntry.Type

/** What was taken down. Repositories and owners compare without regard to case. */
export const TemplateBlocklist = Schema.Struct({
  repositories: Schema.Array(Schema.String),
  owners: Schema.Array(Schema.String),
  digests: Schema.Array(Schema.String),
})
export type TemplateBlocklist = typeof TemplateBlocklist.Type

/** `v1/index.json`. Read it with `decodeTemplateIndex`, not with this schema: one bad entry must not lose the rest. */
export const TemplateIndex = Schema.Struct({
  schema: Schema.Literal(1),
  /** When its content last changed: the job writes nothing in an hour without news. */
  generatedAt: Millis,
  blocklist: TemplateBlocklist,
  templates: Schema.Array(TemplateIndexEntry),
})
export type TemplateIndex = typeof TemplateIndex.Type

/** A repository or a template that isn't listed, with the reason, in `v1/rejected.json`. */
export const RejectedTemplate = Schema.Struct({
  repository: GithubRepository,
  /** null: the whole repository. */
  path: Schema.NullOr(Schema.String),
  commit: GithubCommit,
  reason: Schema.String,
  findings: Schema.Array(TemplateFinding),
})
export type RejectedTemplate = typeof RejectedTemplate.Type

export const RejectedTemplates = Schema.Struct({
  schema: Schema.Literal(1),
  generatedAt: Millis,
  templates: Schema.Array(RejectedTemplate),
})
export type RejectedTemplates = typeof RejectedTemplates.Type

const IndexEnvelope = Schema.Struct({
  schema: Schema.Literal(1),
  generatedAt: Millis,
  blocklist: TemplateBlocklist,
  templates: Schema.Array(Schema.Unknown),
})
const decodeEnvelope = Schema.decodeUnknownOption(IndexEnvelope)
const decodeEntry = Schema.decodeUnknownOption(TemplateIndexEntry)

/**
 * Reads an index that may come from a newer publisher. Unknown keys are ignored and an entry this version can't read
 * is skipped and counted. Null when it isn't an index at all, or its blocklist can't be read: keep the last good copy.
 */
export const decodeTemplateIndex = (value: unknown): { index: TemplateIndex; skipped: number } | null => {
  const envelope = Option.getOrNull(decodeEnvelope(value))
  if (envelope === null) return null
  const templates = envelope.templates.flatMap((entry) => Option.toArray(decodeEntry(entry)))
  return { index: { ...envelope, templates }, skipped: envelope.templates.length - templates.length }
}
