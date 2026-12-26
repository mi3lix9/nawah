import {
  type AutomationDraft,
  type Bot,
  type BotTemplatePackage,
  CAPABILITY_BOT_SKILLS,
  type GithubTemplates,
  type ImportFile,
  type NewBotTemplate,
  type SharedTemplate,
  type TemplateAutomation,
  type TemplateDraft,
  type TemplateEdits,
  type TemplateListing,
  type TemplateOrigin,
  type TemplatePreview,
  type TemplateRef,
  type TemplateSkill,
  type TemplateSort,
  type TemplateTab,
  type TemplateTrigger,
  type TemplateUpdate,
  type UpdateField,
} from "@nawah/contracts"
import {
  browseTemplates,
  digestPackage,
  finishDraft,
  githubFolderLink,
  hasErrors,
  importTemplate,
  parseGithubLink,
  scanPackage,
  takeSkills,
  templateChanges,
  type TemplateFile,
} from "@nawah/templates"
import { NAWAH_TEMPLATES } from "@nawah/templates/nawah"
import { defaultAutomationTarget } from "../botKinds.ts"
import { templateKey } from "../templates.ts"
import { FakeError, type FakeDb } from "./db.ts"

/** One template, wherever it is from, with every version of it. */
interface Kept {
  readonly ref: TemplateRef
  readonly origin: TemplateOrigin
  readonly versions: Array<BotTemplatePackage>
  readonly checked: boolean
  listed: boolean
  delisted: boolean
  blocked: boolean
  readonly stars: number | null
  updatedAt: number | null
  /** My Bot it was shared from. */
  botId: string | null
}

/** What a Bot of mine has from its template. */
interface Made {
  readonly key: string
  readonly from: BotTemplatePackage
  readonly skills: ReadonlyArray<TemplateSkill>
}

const TRIGGERS = ["once", "weekly", "interval", "check-in"]
const COMMIT = "4f3f28b4e6578cd227ff7f4b78ec91d15fd091b5"
const author = { name: "Cobus Greyling", url: "https://github.com/cobusgreyling" }

const example = (over: Partial<BotTemplatePackage> & Pick<BotTemplatePackage, "name">): BotTemplatePackage => ({
  schema: 1,
  description: "An example",
  category: "engineering",
  license: "MIT",
  licenseText: null,
  author,
  photo: null,
  soul: "You are careful and brief.\n",
  instructions: "Do one thing well, and say what you didn't check.\n",
  chatMode: "threads",
  skills: [],
  automations: [],
  connect: [],
  firstTask: null,
  ...over,
})
const skill = (name: string, description: string, body: string, files: TemplateSkill["files"] = []): TemplateSkill => ({
  name,
  files: [{ path: "SKILL.md", text: `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n` }, ...files],
})

const SWEEPER = example({
  name: "CI Sweeper",
  description: "Tells real failures from flaky ones",
  instructions: "# CI Sweeper\n\nRead the failed runs since the last time. Group them by cause.\n",
  skills: [skill("sweep-ci", "Group failed CI runs by cause", "# Sweep CI\n\n1. List the failed runs.")],
  automations: [
    { name: "Morning sweep", prompt: "Sweep CI", when: { _tag: "weekly", days: [0, 1, 2, 3, 4], time: "09:00" } },
  ],
  connect: [{ name: "GitHub", why: "Reads the repositories you name" }],
  firstTask: "Sweep the runs of the last week",
})
const COMMUNITY: ReadonlyArray<{ path: string; stars: number | null; package: BotTemplatePackage }> = [
  { path: "templates/ci-sweeper", stars: null, package: SWEEPER },
  {
    path: "templates/calendar-defender",
    stars: null,
    package: example({ name: "Calendar Defender", description: "Protects focus time", category: "personal" }),
  },
  {
    path: "deploy-helper",
    stars: 42,
    package: example({
      name: "Deploy Helper",
      description: "Ships the main branch",
      author: { name: "Example" },
      // Has something to warn about: a script.
      skills: [skill("ship", "Ship main", "# Ship", [{ path: "ship.sh", text: "#!/bin/sh\ngit push\n" }])],
    }),
  },
]
/** What a GitHub link leads to here: https://github.com/example/bots has two templates, neither in the gallery. */
const GITHUB: Record<string, BotTemplatePackage> = {
  "example/bots triager": example({ name: "Bug triager", description: "Sorts new issues", author: null }),
  "example/bots notes": example({ name: "Note taker", description: "Keeps minutes", author: null }),
}

/** Bot templates and the gallery, like the server's `templates/` (specs/bot-model/SPEC.md §3, §4). */
export class FakeTemplates {
  private readonly all = new Map<string, Kept>()
  private readonly made = new Map<string, Made>()
  /** Whether I am a server admin, who may take templates out of the gallery. */
  admin = false
  /** The public gallery: `off` as with `BOT_REGISTRY_URL=off`. */
  community: "on" | "off" | "waiting" = "on"

  constructor(private readonly db: FakeDb) {}

  seed() {
    const { db } = this
    for (const t of NAWAH_TEMPLATES) this.keep({ _tag: "nawah", id: t.id }, "nawah", t.package)
    for (const { path, stars, package: pkg } of COMMUNITY)
      this.keep(
        { _tag: "github", repository: stars === null ? "cobusgreyling/grok-bot-templates" : "example/deploys", path },
        stars === null ? "catalogue" : "community",
        pkg,
        { stars, updatedAt: db.now() - 86_400_000 },
      )
    this.keep({ _tag: "server", id: "tp_support" as never }, "server", {
      ...example({ name: "Support Replies", description: "Drafts replies for you to review", category: "support" }),
      author: { name: "Hussein" },
    })
  }

  private keep(ref: TemplateRef, origin: TemplateOrigin, pkg: BotTemplatePackage, more: Partial<Kept> = {}): Kept {
    const kept: Kept = {
      ref,
      origin,
      versions: [pkg],
      checked: true,
      listed: true,
      delisted: false,
      blocked: false,
      stars: null,
      updatedAt: origin === "nawah" ? null : this.db.now(),
      botId: null,
      ...more,
    }
    this.all.set(templateKey(ref), kept)
    return kept
  }

  private find(ref: TemplateRef): Kept {
    const kept = this.all.get(templateKey(ref))
    if (!kept) throw new FakeError("NotFound", "template")
    return kept
  }

  private about(
    kept: Kept,
  ): Omit<TemplateListing, "name" | "description" | "category" | "author" | "license" | "warnings"> {
    const { ref } = kept
    return {
      ref,
      digest: digestPackage(kept.versions.at(-1)),
      status: {
        origin: kept.origin,
        checked: kept.checked,
        listed: kept.listed && !kept.delisted,
        delisted: kept.delisted,
        blocked: kept.blocked ? "repository" : null,
        mine: kept.botId !== null,
        canUnlist: this.admin && kept.origin === "server",
      },
      url: ref._tag === "github" ? githubFolderLink(ref.repository, COMMIT, ref.path) : null,
      stars: kept.stars,
      updatedAt: kept.updatedAt,
    }
  }

  private preview(kept: Kept): TemplatePreview {
    const pkg = kept.versions.at(-1)!
    return {
      ...this.about(kept),
      needsOwnFolder: pkg.skills.length > 0,
      version: kept.origin === "server" ? kept.versions.length : null,
      commit: kept.ref._tag === "github" ? COMMIT : null,
      package: pkg,
      findings: scanPackage(pkg),
    }
  }

  list(by: {
    tab: TemplateTab
    query?: string | undefined
    category?: string | undefined
    sort?: TemplateSort | undefined
    cursor?: string | undefined
  }) {
    const inTab = (kept: Kept) => {
      if (by.tab === "mine") return kept.botId !== null
      if (!kept.listed || kept.delisted || kept.blocked || !kept.checked) return false
      const tab = kept.origin === "nawah" || kept.origin === "server" ? kept.origin : "community"
      return (tab !== "community" || this.community === "on") && (by.tab === "all" || by.tab === tab)
    }
    const listings = [...this.all.values()].filter(inTab).map((kept): TemplateListing => {
      const { name, description, category, author, license, ...pkg } = kept.versions.at(-1)!
      const warnings = scanPackage({ name, description, category, author, license, ...pkg }).length
      return { ...this.about(kept), name, description, category, author, license, warnings }
    })
    return {
      ...browseTemplates(listings, by),
      community: { state: this.community, updatedAt: this.community === "on" ? this.db.now() : null },
    }
  }

  get(ref: TemplateRef): TemplatePreview {
    if (ref._tag === "file") throw new FakeError("Invalid", "Open the file again to see its template")
    return this.preview(this.find(ref))
  }

  resolveGithub(link: string): GithubTemplates {
    const parsed = parseGithubLink(link)
    if (!parsed) throw new FakeError("Invalid", "That isn't a link to a GitHub repository or a folder in one")
    const path = parsed.tree?.replace(/^main\/?/, "") ?? ""
    const known = this.all.get(templateKey({ _tag: "github", repository: parsed.repository, path }))
    if (known) return { template: this.preview(known), choices: [], findings: [] }
    const inside = Object.entries(GITHUB).filter(([key]) => key.startsWith(`${parsed.repository} ${path}`))
    if (inside.length === 0) throw new FakeError("NotFound", "nawah-bot.json")
    if (inside.length > 1)
      return {
        template: null,
        choices: inside.map(([key]) => {
          const folder = key.split(" ")[1]!
          return { path: folder, link: githubFolderLink(parsed.repository, "main", folder) }
        }),
        findings: [],
      }
    const ref = { _tag: "github", repository: parsed.repository, path: inside[0]![0].split(" ")[1]! } as const
    const kept = this.keep(ref, "github", inside[0]![1], { checked: false, listed: false, stars: 5, updatedAt: null })
    return { template: this.preview(kept), choices: [], findings: [] }
  }

  importFile(input: { text?: string | undefined; files?: ReadonlyArray<ImportFile> | undefined }) {
    if ((input.text === undefined) === (input.files === undefined))
      throw new FakeError("Invalid", "Send a file's text, or a folder's files")
    const files = (input.files ?? []).map(({ path, text, base64 }): TemplateFile =>
      text !== undefined
        ? { path, text }
        : { path, bytes: Uint8Array.from(atob(base64 ?? ""), (c) => c.charCodeAt(0)) },
    )
    const { package: pkg, findings } = importTemplate(input.text ?? files)
    if (pkg === null || hasErrors(findings)) return { template: null, findings }
    const kept = this.keep({ _tag: "file" }, "file", pkg, { checked: false, listed: false, updatedAt: null })
    return { template: this.preview(kept), findings }
  }

  // ---- Bots made from one ------------------------------------------------------------------------------------

  /** The version that was shown, for `bots.create`; checked like the server does. */
  forNew(
    template: NewBotTemplate,
    input: {
      connectorId: string
      t3ProjectId: string | null
      soul?: string | undefined
      instructions?: string | undefined
    },
  ): BotTemplatePackage {
    const kept = this.find(template.ref)
    const pkg = kept.versions.find((version) => digestPackage(version) === template.digest)
    if (!pkg) throw new FakeError("Invalid", "The template has changed since you looked at it. Look at it again.")
    if (kept.blocked) throw new FakeError("Invalid", "This template was taken down, so no Bot can be made from it")
    if (input.soul !== undefined || input.instructions !== undefined)
      throw new FakeError("Invalid", "The soul and the instructions come from the template: change them after")
    if (pkg.skills.length > 0) this.requireSkills(input.connectorId, input.t3ProjectId)
    return pkg
  }

  private requireSkills(connectorId: string, t3ProjectId: string | null) {
    if (t3ProjectId !== null)
      throw new FakeError("Invalid", "This template has skills, so its Bot needs its own folder")
    if (!this.db.connectors.find((c) => c.id === connectorId)?.capabilities.includes(CAPABILITY_BOT_SKILLS))
      throw new FakeError("Invalid", "This template has skills: update nawah-connector on this computer to use it")
  }

  /** A Bot with a template's skills stays in its own folder. */
  forMove(botId: string, connectorId: string, t3ProjectId: string | null) {
    if (this.made.get(botId)?.skills.length) this.requireSkills(connectorId, t3ProjectId)
  }

  /** `Bot.template` for a Bot that has `made`. */
  private info(kept: Kept, made: Made): Bot["template"] {
    const { from } = made
    return {
      ref: kept.ref,
      name: from.name,
      version: kept.origin === "server" ? Math.max(1, kept.versions.indexOf(from) + 1) : null,
      commit: kept.ref._tag === "github" ? COMMIT : null,
      digest: digestPackage(from),
      skills: made.skills.map((s) => s.name),
      blocked: kept.blocked ? "repository" : null,
    }
  }

  private automationDraft(bot: Bot, automation: TemplateAutomation, timeZone: string): AutomationDraft {
    const rooms = bot.homeGroupId ? { [bot.homeGroupId]: this.db.groupInfo(bot.homeGroupId) } : {}
    return {
      ...automation,
      enabled: false,
      target: defaultAutomationTarget({ groups: rooms } as never, bot) ?? { _tag: "quiet" },
      activeHours: null,
      timeZone,
      thread: automation.when._tag === "check-in" ? "fresh" : "continue",
      skipIfNothingNew: true,
    }
  }

  private setPhoto(botId: string, pkg: BotTemplatePackage) {
    if (pkg.photo && this.db.options.photoBucket !== false)
      this.db.setBotPhoto(botId, { contentType: pkg.photo.mediaType, data: pkg.photo.data })
  }

  /** After the Bot was stored: its photo, its automations (paused) and where it came from. */
  finishNew(bot: Bot, template: NewBotTemplate, pkg: BotTemplatePackage): Bot {
    const kept = this.find(template.ref)
    const made = { key: templateKey(template.ref), from: pkg, skills: pkg.skills }
    this.made.set(bot.id, made)
    for (const automation of pkg.automations)
      this.db.agents.save(bot.id, null, this.automationDraft(bot, automation, template.timeZone ?? "UTC"))
    if (!bot.avatar) this.setPhoto(bot.id, pkg)
    return this.db.saveBot({ ...this.db.bots.get(bot.id)!, template: this.info(kept, made) })
  }

  // ---- sharing -----------------------------------------------------------------------------------------------

  private sharedAs(botId: string): (SharedTemplate & { kept: Kept }) | null {
    const kept = [...this.all.values()].find((k) => k.botId === botId)
    if (!kept || kept.ref._tag !== "server") return null
    return {
      kept,
      id: kept.ref.id,
      version: kept.versions.length,
      digest: digestPackage(kept.versions.at(-1)),
      listed: kept.listed && !kept.delisted,
      delisted: kept.delisted,
      updatedAt: kept.updatedAt!,
    }
  }

  draft(botId: string, edits: TemplateEdits = {}, forPublic = false): TemplateDraft {
    const bot = this.db.ownBot(botId)
    const connector = this.db.connectors.find((c) => c.id === bot.connectorId)
    const computer = !connector?.online
      ? "offline"
      : connector.capabilities.includes(CAPABILITY_BOT_SKILLS)
        ? "ready"
        : "outdated"
    const own = this.made.get(botId)?.skills ?? []
    const live = computer === "ready" ? this.db.botSkills(botId).filter((s) => !own.some((o) => o.name === s.name)) : []
    const listed = [...own.map(({ name }) => ({ name, description: null, place: "bot" as const })), ...live]
    const chosen: ReadonlyArray<string> = edits.skills ?? []
    const unknown = chosen.find((name) => !listed.some((s) => s.name === name))
    if (unknown !== undefined)
      throw new FakeError(
        "Invalid",
        computer === "offline"
          ? "Your computer is offline, so its skills can't be read"
          : `This Bot has no skill "${unknown}"`,
      )
    const automations = this.db.agents.list(botId)
    const problemOf = (a: (typeof automations)[number]) =>
      !TRIGGERS.includes(a.when._tag) ? "place" : a.when._tag === "once" && a.when.at <= this.db.now() ? "past" : null
    const wanted: ReadonlyArray<string> =
      edits.automations ?? automations.filter((a) => a.createdBy === "owner").map((a) => a.id)
    const included = automations.filter((a) => problemOf(a) === null && wanted.includes(a.id)).slice(0, 10)
    const photo = edits.photo === false ? undefined : this.db.photos.get(botId)
    const finished = finishDraft(
      {
        schema: 1,
        name: edits.name ?? bot.displayName,
        description: edits.description ?? (bot.role.trim() || bot.displayName),
        category: edits.category ?? "assistant",
        license: edits.license ?? null,
        licenseText: edits.licenseText ?? null,
        author: edits.author === undefined ? { name: this.db.people.get(this.db.meId)!.displayName } : edits.author,
        photo: photo ? { mediaType: photo.contentType, data: photo.data } : null,
        soul: edits.soul ?? bot.soul,
        instructions: edits.instructions ?? bot.instructions,
        chatMode: edits.chatMode ?? bot.chatMode,
        skills: chosen
          .map((name) => own.find((s) => s.name === name) ?? skill(name, `The ${name} skill`, `# ${name}`))
          .sort((a, b) => (a.name < b.name ? -1 : 1)),
        automations: included.map(({ name, prompt, when }) => ({ name, prompt, when: when as TemplateTrigger })),
        connect: edits.connect ?? [],
        firstTask: edits.firstTask ?? null,
      },
      { forPublic },
    )
    const shared = this.sharedAs(botId)
    return {
      ...finished,
      skills: listed.map((s) => ({ ...s, included: chosen.includes(s.name), problem: null, leftOut: [] })),
      computer,
      automations: automations.map((a) => ({
        id: a.id,
        name: a.name,
        included: included.includes(a),
        problem: problemOf(a),
      })),
      shared: shared && this.wire(shared),
    }
  }

  private wire({ kept: _, ...shared }: SharedTemplate & { kept: Kept }): SharedTemplate {
    return shared
  }

  publish(botId: string, edits: TemplateEdits | undefined, digest: string, listed: boolean): SharedTemplate {
    const draft = this.draft(botId, edits)
    if (draft.package === null || hasErrors(draft.findings))
      throw new FakeError("Invalid", draft.findings[0]?.message ?? "This template has errors")
    if (draft.digest !== digest)
      throw new FakeError("Conflict", "The Bot has changed since you looked at it. Look at it again.")
    const before = this.sharedAs(botId)
    if (before === null)
      this.keep({ _tag: "server", id: this.db.nextId("tp") as never }, "server", draft.package, { listed, botId })
    else {
      before.kept.listed = listed
      if (before.digest !== digest) {
        before.kept.versions.push(draft.package)
        before.kept.updatedAt = this.db.now()
      }
    }
    return this.wire(this.sharedAs(botId)!)
  }

  unpublish(id: string) {
    const [key, kept] = [...this.all].find(([, k]) => k.ref._tag === "server" && k.ref.id === id) ?? []
    if (!key || kept?.botId == null) throw new FakeError("NotFound", "template")
    this.all.delete(key)
  }

  unlist(id: string, unlisted: boolean, author = false) {
    if (!this.admin) throw new FakeError("Forbidden", "Only a server admin can do this")
    const kept = this.find({ _tag: "server", id: id as never })
    // Everything shared from here is mine.
    const same = author ? [...this.all.values()].filter((k) => (k.botId !== null) === (kept.botId !== null)) : [kept]
    for (const one of same) if (one.origin === "server") one.delisted = unlisted
  }

  // ---- updates ----------------------------------------------------------------------------------------------

  private changesFor(botId: string) {
    const bot = this.db.ownBot(botId)
    const made = this.made.get(botId)
    const kept = made && this.all.get(made.key)
    if (!made || !kept || kept.blocked || kept.origin === "file") return null
    const to = kept.versions.at(-1)!
    const has = { skills: made.skills, automations: this.db.agents.list(botId) }
    const changes = templateChanges(bot, has, made.from, to)
    return changes && { bot, made, kept, to, changes }
  }

  updateFor(botId: string): TemplateUpdate | null {
    const found = this.changesFor(botId)
    if (found === null) return null
    const automations = found.changes.automations.map(({ mine: _, ...change }) => change)
    return { template: this.preview(found.kept), ...found.changes, automations }
  }

  applyUpdate(botId: string, digest: string, fields: ReadonlyArray<UpdateField>, chosen: ReadonlyArray<string>): Bot {
    const found = this.changesFor(botId)
    if (found === null || digestPackage(found.to) !== digest)
      throw new FakeError("Invalid", "The template has changed since you looked at it. Look at it again.")
    const { bot, made, kept, to, changes } = found
    const taken = changes.skills.map((s) => s.name).filter((name) => chosen.includes(name))
    const skills = takeSkills(made.skills, to, taken)
    if (taken.length > 0 && skills.length > 0)
      this.requireSkills(bot.connectorId, bot.ownFolder ? null : bot.t3ProjectId)
    const next: Made = { key: made.key, from: to, skills }
    this.made.set(botId, next)
    if (fields.includes("automations"))
      for (const { change, automation, mine } of changes.automations)
        if (change !== "removed")
          this.db.agents.save(
            botId,
            mine?.id ?? null,
            mine ? { ...mine, ...automation, enabled: false } : this.automationDraft(bot, automation, "UTC"),
          )
    if (fields.includes("photo") && changes.photo) this.setPhoto(botId, to)
    const texts = Object.fromEntries(
      changes.texts
        .filter((t) => fields.includes(t.field))
        .map((t) => [t.field === "name" ? "displayName" : t.field, t.to]),
    ) as Partial<Bot>
    const recipe = taken.length > 0 || "soul" in texts || "instructions" in texts
    return this.db.saveBot({
      ...this.db.bots.get(botId)!,
      ...texts,
      recipeVersion: bot.recipeVersion + (recipe ? 1 : 0),
      template: this.info(kept, next),
    })
  }

  // ---- for tests and demos --------------------------------------------------------------------------------------

  /** The author shares a new version. */
  release(ref: TemplateRef, change: Partial<BotTemplatePackage>) {
    const kept = this.find(ref)
    kept.versions.push({ ...kept.versions.at(-1)!, ...change })
  }

  /** The public gallery takes a template down: the owners of its Bots are warned. */
  takeDown(ref: TemplateRef) {
    const kept = this.find(ref)
    kept.blocked = true
    for (const [botId, made] of this.made)
      if (made.key === templateKey(ref))
        this.db.saveBot({ ...this.db.bots.get(botId)!, template: this.info(kept, made) })
  }
}
