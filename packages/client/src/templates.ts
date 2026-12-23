// Bot templates for views on any platform (specs/bot-model/SPEC.md §3, §4): the gallery, the preview, making a Bot from
// one, sharing a Bot and taking an update. A template's text is a stranger's: views show it as text, never as Markdown
// with links or images.
import {
  type Bot,
  type BotId,
  type BotTemplatePackage,
  CAPABILITY_BOT_SKILLS,
  type ChatMode,
  type Connector,
  type DraftSkill,
  type GithubTemplates,
  type ImportedTemplate,
  type ImportFile,
  type SharedTemplate,
  type TemplateDraft,
  type TemplateEdits,
  type TemplateFinding,
  type TemplateId,
  type TemplatePage,
  type TemplatePreview,
  type TemplateRef,
  type TemplateSort,
  type TemplateStatus,
  type TemplateTab,
  type TemplateUpdate,
  type UpdateField,
} from "@nawah/contracts"
import { parseGithubLink, type TemplateFile, writePackage } from "@nawah/templates"
import { Effect } from "effect"
import type { StoreUpdate } from "./botAccess.ts"
import type { Call, ClientFailure } from "./NawahClient.ts"
import { withBotCopy } from "./store.ts"

// ---- the gallery ---------------------------------------------------------------------------------------

export const TEMPLATE_TABS: ReadonlyArray<TemplateTab> = ["all", "nawah", "server", "community", "mine"]

export interface TemplateQuery {
  readonly tab: TemplateTab
  readonly query: string
  readonly category: string | null
  readonly sort: TemplateSort
}
export const ALL_TEMPLATES: TemplateQuery = { tab: "all", query: "", category: null, sort: "stars" }

/** Stays the same for one template, whatever its version: a list's key. */
export const templateKey = (ref: TemplateRef): string => {
  switch (ref._tag) {
    case "github":
      return `github ${ref.repository.toLowerCase()} ${ref.path}`
    case "file":
      return "file"
    default:
      return `${ref._tag} ${ref.id}`
  }
}

/** The first page, or the one after `before`, which comes back with the new ones added. */
export const loadTemplates = (
  call: Call,
  { tab, query, category, sort }: TemplateQuery,
  before: TemplatePage | null = null,
): Effect.Effect<TemplatePage, ClientFailure> =>
  Effect.map(
    call("templates.list", {
      tab,
      sort,
      ...(query.trim() === "" ? {} : { query: query.trim().slice(0, 100) }),
      ...(category === null ? {} : { category }),
      ...(before?.next ? { cursor: before.next } : {}),
    }),
    (page) => {
      if (before === null) return page
      // The gallery may have changed between two pages.
      const have = new Set(before.templates.map((t) => templateKey(t.ref)))
      return {
        ...page,
        templates: [...before.templates, ...page.templates.filter((t) => !have.has(templateKey(t.ref)))],
      }
    },
  )

/** What to say about a template, the most important thing first. */
export type TemplateBadge = "blocked" | "delisted" | "not-checked" | "link-only" | "nawah" | "server" | "community"

export const templateBadge = (status: TemplateStatus): TemplateBadge => {
  if (status.blocked !== null) return "blocked"
  if (status.delisted) return "delisted"
  if (!status.checked) return "not-checked"
  if (status.origin === "nawah") return "nawah"
  if (status.origin === "server") return status.listed ? "server" : "link-only"
  return "community"
}

// ---- links ---------------------------------------------------------------------------------------------

/** The page of a template shared on this server, for its link. */
export const templatePath = (id: TemplateId): string => `/bots/t/${id}`

/** The template a pasted link or a path names on this server, or null. */
export const templateIdOfLink = (link: string): TemplateId | null =>
  (/(?:^|\/)bots\/t\/(tp_[A-Za-z0-9_-]{1,61})(?:[/?#]|$)/.exec(link.trim())?.[1] as TemplateId | undefined) ?? null

/** The template a message links to, if any; with `servers` (origins), only a link to one of them. */
export const templateLinkIn = (body: string, servers: ReadonlyArray<string> | null = null): TemplateId | null => {
  const hosts = servers?.map((s) => s.replace(/^https?:\/\//i, "").toLowerCase())
  for (const m of body.matchAll(/https?:\/\/([^\s/]+)\/bots\/t\/(tp_[A-Za-z0-9_-]{1,61})(?![A-Za-z0-9_-])/gi))
    if (!hosts || hosts.includes(m[1]!.toLowerCase())) return m[2] as TemplateId
  return null
}

/** Shaped like something `resolveGithubTemplate` takes, to turn the button on as someone types. */
export const isGithubLink = (link: string): boolean => parseGithubLink(link) !== null

export const resolveGithubTemplate = (call: Call, link: string): Effect.Effect<GithubTemplates, ClientFailure> =>
  call("templates.resolveGithub", { link: link.trim() })

// ---- one template --------------------------------------------------------------------------------------

export const loadTemplate = (call: Call, ref: TemplateRef): Effect.Effect<TemplatePreview, ClientFailure> =>
  call("templates.get", { ref })

/** `input`: the text of one file, or the files of a folder. */
export const importTemplateFile = (
  call: Call,
  input: string | ReadonlyArray<ImportFile>,
): Effect.Effect<ImportedTemplate, ClientFailure> =>
  call("templates.import", typeof input === "string" ? { text: input } : { files: input })

export const templateErrors = (findings: ReadonlyArray<TemplateFinding>): ReadonlyArray<TemplateFinding> =>
  findings.filter((f) => f.level === "error")
export const templateWarnings = (findings: ReadonlyArray<TemplateFinding>): ReadonlyArray<TemplateFinding> =>
  findings.filter((f) => f.level === "warning")

export const canUseTemplate = (template: TemplatePreview): boolean =>
  template.status.blocked === null && templateErrors(template.findings).length === 0

/** Whether the template's Bot can work on this computer: skills need a connector that writes them. */
export const computerFits = (
  template: Pick<TemplatePreview, "needsOwnFolder">,
  computer: Pick<Connector, "capabilities">,
): boolean => !template.needsOwnFolder || computer.capabilities.includes(CAPABILITY_BOT_SKILLS)

/**
 * What New Bot starts with. `create` goes into `bots.create` beside the owner's own choices, without a soul or
 * instructions. The permission mode is never the template's. `firstTask` goes into the composer, unsent.
 */
export const newBotFromTemplate = (
  template: TemplatePreview,
  timeZone: string,
): {
  readonly create: { readonly template: { ref: TemplateRef; digest: string; timeZone: string } }
  readonly displayName: string
  readonly chatMode: ChatMode
  readonly needsOwnFolder: boolean
  readonly firstTask: string | null
} => ({
  create: { template: { ref: template.ref, digest: template.digest, timeZone } },
  displayName: template.package.name,
  chatMode: template.package.chatMode ?? "threads",
  needsOwnFolder: template.needsOwnFolder,
  firstTask: template.package.firstTask,
})

/** My Bot's template was taken down since: warn me. The Bot goes on working. */
export const templateTakenDown = (bot: Pick<Bot, "template">): boolean => (bot.template?.blocked ?? null) !== null

/** A Bot with a template's skills stays in its own folder: the Move screen offers no project. */
export const keepsOwnFolder = (bot: Pick<Bot, "template">): boolean => (bot.template?.skills.length ?? 0) > 0

/** The Bot can move to this computer: its template's skills have to be written there. */
export const mayMoveTo = (bot: Pick<Bot, "template">, computer: Pick<Connector, "capabilities">): boolean =>
  computerFits({ needsOwnFolder: keepsOwnFolder(bot) }, computer)

// ---- sharing my Bot ------------------------------------------------------------------------------------

export const loadTemplateDraft = (
  call: Call,
  botId: BotId,
  edits: TemplateEdits = {},
  forPublic = false,
): Effect.Effect<TemplateDraft, ClientFailure> => call("templates.draft", { botId, edits, forPublic })

const toggled = <A>(all: ReadonlyArray<A>, one: A, on: boolean): ReadonlyArray<A> =>
  on ? [...all.filter((a) => a !== one), one] : all.filter((a) => a !== one)

/** The edits after a skill's switch moved. No skill is in a template until its owner turns it on. */
export const withDraftSkill = (edits: TemplateEdits, name: string, on: boolean): TemplateEdits => ({
  ...edits,
  skills: toggled(edits.skills ?? [], name, on),
})

/** The edits after an automation's switch moved. */
export const withDraftAutomation = (
  edits: TemplateEdits,
  draft: Pick<TemplateDraft, "automations">,
  id: TemplateDraft["automations"][number]["id"],
  on: boolean,
): TemplateEdits => ({
  ...edits,
  automations: toggled(edits.automations ?? draft.automations.filter((a) => a.included).map((a) => a.id), id, on),
})

/** It may hold something private: it is for the whole computer, or the computer didn't say where it is. */
export const maybePrivateSkill = (skill: Pick<DraftSkill, "place">): boolean =>
  skill.place === "computer" || skill.place === null

export const canShareDraft = (draft: TemplateDraft): boolean =>
  draft.digest !== null && templateErrors(draft.findings).length === 0

/** Shares exactly what `draft` showed; `edits` are the ones it was loaded with. */
export const shareTemplate = (
  call: Call,
  botId: BotId,
  draft: TemplateDraft & { readonly digest: string },
  edits: TemplateEdits,
  listed: boolean,
): Effect.Effect<SharedTemplate, ClientFailure> =>
  call("templates.publish", { botId, edits, digest: draft.digest, listed })

const fileName = (name: string) =>
  name
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-|-$/g, "") || "bot"

/** One file with the whole template; `importTemplateFile` reads it again. */
export const templateDownload = (pkg: BotTemplatePackage): { readonly name: string; readonly text: string } => ({
  name: `${fileName(pkg.name)}.nawah-bot.json`,
  text: `${JSON.stringify(pkg, null, 2)}\n`,
})

/** The folder to put in a public repository, for "Everyone, through GitHub". */
export const templateFolder = (
  pkg: BotTemplatePackage,
): { readonly name: string; readonly files: ReadonlyArray<TemplateFile> } => ({
  name: fileName(pkg.name),
  files: writePackage(pkg),
})

// ---- updates -------------------------------------------------------------------------------------------

export const loadTemplateUpdate = (call: Call, botId: BotId): Effect.Effect<TemplateUpdate | null, ClientFailure> =>
  call("templates.updateFor", { botId })

/** What the owner takes from an update. */
export interface UpdateParts {
  readonly fields: ReadonlyArray<UpdateField>
  readonly skills: ReadonlyArray<string>
}

/** Everything the owner hasn't changed themselves; the rest is theirs to turn on. The name is always theirs. */
export const suggestedParts = (update: TemplateUpdate): UpdateParts => ({
  fields: [
    ...update.texts.filter((t) => !t.edited && t.field !== "name").map((t) => t.field),
    ...(update.photo ? (["photo"] as const) : []),
    ...(update.automations.some((a) => a.change !== "removed" && !a.edited) ? (["automations"] as const) : []),
  ],
  skills: update.skills.filter((s) => !s.edited).map((s) => s.name),
})

/** Takes these parts. With none, the Bot stays as it is and this version isn't offered again. */
export const takeTemplateUpdate = (
  call: Call,
  botId: BotId,
  update: TemplateUpdate,
  parts: UpdateParts,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("templates.applyUpdate", { botId, digest: update.template.digest, ...parts }),
    (bot): StoreUpdate =>
      (s) =>
        withBotCopy(s, bot),
  )
