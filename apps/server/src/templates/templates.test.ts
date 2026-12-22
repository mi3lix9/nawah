import { it } from "@effect/vitest"
import {
  type AutomationDraft,
  type Bot,
  CAPABILITY_BOT_RECIPES,
  CAPABILITY_BOT_SKILLS,
  CAPABILITY_SKILLS,
  type Person,
  type SessionId,
  type TemplateId,
} from "@nawah/contracts"
import { digestPackage } from "@nawah/templates"
import { NAWAH_TEMPLATES } from "@nawah/templates/nawah"
import { Effect, Redacted } from "effect"
import { TestClock } from "effect/testing"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld, setCapabilities, until } from "../../test/bots.ts"
import { fakeInternet, packageOf, published, REGISTRY, templateFilesIn } from "../../test/github.ts"
import { listen, makeTestApp, person, send } from "../../test/support.ts"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { agentHandlers } from "../rpc/agentHandlers.ts"
import { handlers } from "../rpc/handlers.ts"
import { galleryRound } from "./TemplateGallery.ts"

const CAPABLE = [CAPABILITY_BOT_RECIPES, CAPABILITY_SKILLS, CAPABILITY_BOT_SKILLS]
const SKILL = "---\nname: triage\ndescription: Sort new issues\nallowed-tools: Bash\n---\n\n# Triage\n"
const MORNING = {
  name: "Morning triage",
  prompt: "Triage new issues",
  when: { _tag: "weekly", days: [1, 2, 3], time: "09:00" },
}
/** 1 by 1, white, with a comment that must not travel. */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=="

/** Every RPC handler as one person's socket has them. */
const as = (who: Pick<Person, "id">) =>
  Effect.gen(function* () {
    return { ...(yield* handlers), ...(yield* agentHandlers) }
  }).pipe(Effect.provideService(CurrentPerson, { personId: who.id, sessionId: "test" as SessionId }))
type Rpcs = Effect.Success<ReturnType<typeof as>>

/** What a call failed with: its message, else its tag. */
const refusal = <A, E extends { readonly _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(self), (e) => ("message" in e && e.message ? String(e.message) : e._tag))

let n = 0
const newBot = (connectorId: Bot["connectorId"], extra: Partial<Parameters<Rpcs["bots.create"]>[0]>) => ({
  connectorId,
  t3ProjectId: null,
  handle: `tpl${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`,
  displayName: "Mine",
  replyIn: "mention" as const,
  runtimeMode: "approval-required" as const,
  model: null,
  ...extra,
})

const net = fakeInternet()
const admins = new Set<string>()
const app = makeTestApp(PhotoStore.layerMemory, {
  remote: net.layer,
  templates: { registryUrl: REGISTRY, githubToken: Redacted.make("the-token"), adminIds: admins },
})

/** Ann with a computer that can write skills and a Bot of her own; Ben with nothing yet. */
const world = Effect.gen(function* () {
  net.state.intercept = () => undefined
  const w = yield* botWorld()
  yield* setCapabilities(w.connectorId, CAPABLE)
  const ben = yield* person("ben")
  return { ...w, ann: w.owner, annRpc: yield* as(w.owner), ben, benRpc: yield* as(ben) }
})

/** Imports a package's text, and answers how to make a Bot from it. */
const imported = (rpcs: Rpcs, pkg: unknown) =>
  Effect.map(rpcs["templates.import"]({ text: JSON.stringify(pkg) }), ({ template, findings }) => {
    if (template === null) throw new Error(JSON.stringify(findings))
    return { ref: template.ref, digest: template.digest }
  })

it.layer(app, { timeout: 120_000 })("Bot templates", (it) => {
  it.effect("a Bot is made from exactly what was previewed, with the owner's own mode", () =>
    Effect.gen(function* () {
      const { ann, annRpc, connectorId, benRpc, ben } = yield* world
      const ref = { _tag: "nawah", id: "coder" } as const
      const shown = yield* annRpc["templates.get"]({ ref })
      expect(shown).toMatchObject({
        digest: NAWAH_TEMPLATES[1]!.digest,
        findings: [],
        needsOwnFolder: false,
        status: { origin: "nawah", checked: true, listed: true, blocked: null },
      })
      const make = (extra: Partial<Parameters<Rpcs["bots.create"]>[0]>) =>
        annRpc["bots.create"](newBot(connectorId, extra))
      expect(yield* refusal(make({ template: { ref, digest: "0".repeat(64) } }))).toContain("changed since you looked")
      expect(yield* refusal(make({ template: { ref, digest: shown.digest }, soul: "Other" }))).toContain(
        "come from the template",
      )
      expect(yield* refusal(make({ template: { ref, digest: shown.digest, timeZone: "Mars/Base" } }))).toContain(
        "time zone",
      )
      const made = yield* make({ template: { ref, digest: shown.digest }, t3ProjectId: "proj-1" as never })
      expect(made).toMatchObject({
        displayName: "Mine",
        soul: shown.package.soul,
        instructions: shown.package.instructions,
        chatMode: "threads",
        runtimeMode: "approval-required",
        recipeVersion: 1,
        t3ProjectId: "proj-1",
        template: { ref, name: "Coder", digest: shown.digest, skills: [], blocked: null },
      })
      // Where it came from is its owner's to know.
      const { group } = yield* annRpc["groups.create"]({ name: "G", firstRoomName: "general", memberIds: [ben.id] })
      const seen = yield* listen(ben.id)
      yield* annRpc["groups.addBot"]({ groupId: group.id, botId: made.id })
      yield* annRpc["bots.update"]({ botId: made.id, displayName: "Still mine" })
      const events = yield* until(
        () => seen.flatMap((e) => (e._tag === "BotStatusChanged" && e.bot?.id === made.id ? [e.bot] : [])),
        (bots) => bots.length > 0,
      )
      expect(events.every((bot) => bot.template === null)).toBe(true)
      expect(yield* refusal(benRpc["templates.updateFor"]({ botId: made.id }))).toContain("isn't yours")
      expect((yield* annRpc["bots.list"]()).find(({ bot }) => bot.id === made.id)?.bot.template?.name).toBe("Coder")
      expect(ann.id).toBe(made.ownerId)
    }),
  )

  it.effect("a file: its skills need an own folder and a computer that writes them, its automations are paused", () =>
    Effect.gen(function* () {
      const { annRpc, benRpc, connectorId, fake } = yield* world
      const pkg = {
        ...packageOf(
          { skills: ["skills/triage"], automations: [MORNING], firstTask: "Go" },
          { "skills/triage/SKILL.md": SKILL },
        ),
        photo: { mediaType: "image/png", data: PNG },
      }
      const template = { ...(yield* imported(annRpc, pkg)), timeZone: "Asia/Riyadh" }
      expect(template).toMatchObject({ ref: { _tag: "file" }, digest: digestPackage(pkg) })
      const make = (extra: Partial<Parameters<Rpcs["bots.create"]>[0]> = {}) =>
        annRpc["bots.create"](newBot(connectorId, { template, ...extra }))
      expect(yield* refusal(make({ t3ProjectId: "proj-1" as never }))).toContain("needs its own folder")
      yield* setCapabilities(connectorId, [CAPABILITY_BOT_RECIPES])
      expect(yield* refusal(make())).toContain("update nawah-connector")
      yield* setCapabilities(connectorId, CAPABLE)
      // A file is only for whoever opened it.
      expect(yield* refusal(benRpc["templates.get"]({ ref: template.ref }))).toContain("Open the file again")

      const made = yield* make({ kind: "me" })
      expect(made).toMatchObject({ ownFolder: true, template: { skills: ["triage"], version: null } })
      expect(made.photoUpdatedAt).not.toBeNull()
      expect(yield* annRpc["automations.list"]({ botId: made.id })).toMatchObject([
        { ...MORNING, enabled: false, nextAt: null, timeZone: "Asia/Riyadh", target: { _tag: "bot-chat" } },
      ])

      // The skills go along with a turn, only to a computer that knows them.
      const chat = yield* annRpc["bots.openChat"]({ botId: made.id })
      const ask = Effect.gen(function* () {
        const before = fake.starts().length
        yield* send(made.ownerId, chat.id, "hi")
        const starts = yield* until(
          () => fake.starts(),
          (all) => all.length > before,
        )
        yield* fake.emit(made.id, (turnId) => ({ _tag: "Completed", turnId, text: "ok" }))
        return starts.at(-1)!
      })
      expect((yield* ask).recipe).toEqual({
        version: 1,
        soul: "You sort.\n",
        instructions: "Label each new issue.\n",
        skills: [{ name: "triage", files: [{ path: "SKILL.md", text: SKILL }] }],
      })
      yield* setCapabilities(connectorId, [CAPABILITY_BOT_RECIPES])
      expect((yield* ask).recipe).not.toHaveProperty("skills")

      expect(
        yield* refusal(annRpc["bots.move"]({ botId: made.id, connectorId, t3ProjectId: "proj-1" as never })),
      ).toContain("needs its own folder")
    }),
  )

  it.effect("a Bot for one Group: its automations post in the Group", () =>
    Effect.gen(function* () {
      const { annRpc, connectorId } = yield* world
      const { group } = yield* annRpc["groups.create"]({ name: "Home", firstRoomName: "general", memberIds: [] })
      const { rooms } = yield* annRpc["groups.get"]({ groupId: group.id })
      const template = yield* imported(annRpc, packageOf({ automations: [MORNING] }))
      const made = yield* annRpc["bots.create"](newBot(connectorId, { template, kind: "group", homeGroupId: group.id }))
      expect(yield* annRpc["automations.list"]({ botId: made.id })).toMatchObject([
        { enabled: false, target: { _tag: "conversation", conversationId: rooms[0]!.room.conversationId } },
      ])
    }),
  )

  it.effect("a hostile package is refused before anything is kept", () =>
    Effect.gen(function* () {
      const { annRpc } = yield* world
      const good = packageOf({ skills: ["skills/triage"] }, { "skills/triage/SKILL.md": SKILL })
      const read = (pkg: unknown) => annRpc["templates.import"]({ text: JSON.stringify(pkg) })
      const skill = (path: string, name = "triage") => ({
        ...good,
        skills: [
          {
            name,
            files: [
              { path: "SKILL.md", text: SKILL },
              { path, text: "x" },
            ],
          },
        ],
      })
      for (const bad of [
        skill("../../.bashrc"),
        skill("CLAUDE.md"),
        skill("a.md", "../evil"),
        { ...good, soul: `token ghp_${"x7Kd92LmQz41RtVb83"}${"NcWp05YhGs6JfEuAo2"}` },
        { ...good, instructions: "x".repeat(50_001) },
        { ...good, automations: [{ ...MORNING, when: { _tag: "webhook" } }] },
        { ...good, skills: Array.from({ length: 21 }, (_, i) => ({ ...good.skills[0]!, name: `s${i}` })) },
      ]) {
        const { template, findings } = yield* read(bad)
        expect([template, findings[0]?.level]).toEqual([null, "error"])
      }
      expect(yield* refusal(annRpc["templates.import"]({}))).toContain("Send a file's text")
      const large = Array.from({ length: 3 }, (_, i) => ({ path: `${i}.md`, text: "x".repeat(1024 * 1024) }))
      expect(yield* refusal(annRpc["templates.import"]({ files: large }))).toContain("larger than")
    }),
  )

  it.effect("a draft shows what would be shared; a skill only when its owner picks it, and never what is private", () =>
    Effect.gen(function* () {
      const { annRpc, benRpc, ben, bot, fake } = yield* world
      const files = { "SKILL.md": SKILL }
      fake.config.skills = [
        { name: "triage", description: "Sort", place: "project", files, leftOut: ["logo.png"] },
        { name: "private", description: null, place: "computer", files },
        { name: "broken", description: null, place: null },
        { name: "plugin:Odd", description: null, place: "computer", files },
      ]
      yield* annRpc["bots.update"]({ botId: bot.id, soul: "Calm.", instructions: "Sort things." })
      yield* annRpc["agents.setNotes"]({ botId: bot.id, notes: "MY SECRET NOTES" })
      const { group } = yield* annRpc["groups.create"]({ name: "Acme", firstRoomName: "deals", memberIds: [ben.id] })
      yield* annRpc["groups.addBot"]({ groupId: group.id, botId: bot.id })
      const { rooms } = yield* annRpc["groups.get"]({ groupId: group.id })
      const draftOf = (extra: Partial<AutomationDraft>): AutomationDraft => ({
        name: "Digest",
        enabled: true,
        when: { _tag: "interval", minutes: 60 },
        prompt: `Ask @${ben.handle} and @nobody_here`,
        target: { _tag: "conversation", conversationId: rooms[0]!.room.conversationId },
        activeHours: null,
        timeZone: "UTC",
        thread: "continue",
        skipIfNothingNew: true,
        ...extra,
      })
      yield* annRpc["automations.save"]({ botId: bot.id, id: null, draft: draftOf({}) })
      yield* annRpc["automations.save"]({
        botId: bot.id,
        id: null,
        draft: draftOf({ name: "Hook", when: { _tag: "webhook" } }),
      })

      const draft = yield* annRpc["templates.draft"]({ botId: bot.id })
      expect(draft).toMatchObject({ computer: "ready", shared: null })
      expect(draft.skills.map((s) => [s.name, s.place, s.included, s.problem === null])).toEqual([
        ["triage", "project", false, true],
        ["private", "computer", false, true],
        ["broken", null, false, true],
        ["plugin:Odd", "computer", false, false],
      ])
      expect(draft.automations.map((a) => [a.name, a.included, a.problem])).toEqual([
        ["Digest", true, null],
        ["Hook", false, "place"],
      ])
      expect(draft.package).toMatchObject({
        name: "Pony",
        soul: "Calm.",
        skills: [],
        automations: [
          { name: "Digest", prompt: "Ask someone and @nobody_here", when: { _tag: "interval", minutes: 60 } },
        ],
      })
      expect(fake.commands.some((c) => c._tag === "ReadSkill")).toBe(false)
      const text = JSON.stringify(draft.package)
      for (const word of [
        "SECRET NOTES",
        "Acme",
        "deals",
        ben.handle,
        "proj-1",
        "Project One",
        "test-box",
        "runtimeMode",
      ])
        expect(text, word).not.toContain(word)

      const picked = yield* annRpc["templates.draft"]({ botId: bot.id, edits: { skills: ["triage", "broken"] } })
      expect(picked.skills.map((s) => [s.included, s.problem])).toEqual([
        [true, null],
        [false, null],
        [false, "The skill can't be read"],
        [false, expect.any(String)],
      ])
      expect(picked.package!.skills).toEqual([{ name: "triage", files: [{ path: "SKILL.md", text: SKILL }] }])
      expect(picked.findings.map((f) => f.rule)).toContain("hidden-file")
      expect(yield* refusal(annRpc["templates.draft"]({ botId: bot.id, edits: { skills: ["other"] } }))).toContain(
        "no skill",
      )
      expect(yield* refusal(benRpc["templates.draft"]({ botId: bot.id }))).toContain("isn't yours")

      const open = yield* annRpc["templates.draft"]({ botId: bot.id, forPublic: true })
      expect(open.findings.map((f) => f.rule)).toEqual(["license"])
    }),
  )

  it.effect("sharing: refused with an error or a change, then listed, versioned, taken out and taken back", () =>
    Effect.gen(function* () {
      const { ann, annRpc, ben, benRpc, bot, connectorId } = yield* world
      const botId = bot.id
      yield* annRpc["bots.update"]({ botId, instructions: `Use ghp_${"x7Kd92LmQz41RtVb83"}${"NcWp05YhGs6JfEuAo2"}` })
      const bad = yield* annRpc["templates.draft"]({ botId })
      expect(bad.findings[0]).toMatchObject({ level: "error", rule: "secret" })
      expect(yield* refusal(annRpc["templates.publish"]({ botId, digest: bad.digest!, listed: true }))).toContain(
        "secret",
      )

      const word = `w${ann.handle}`
      yield* annRpc["bots.update"]({ botId, instructions: "Sort things." })
      const edits = { name: `Sorter ${word}`, description: "Sorts", category: "support" }
      const first = yield* annRpc["templates.draft"]({ botId, edits })
      yield* annRpc["bots.update"]({ botId, instructions: "Sort all things." })
      const stale = { botId, edits, digest: first.digest!, listed: false }
      expect(yield* refusal(annRpc["templates.publish"](stale))).toContain("has changed")
      expect(yield* refusal(benRpc["templates.publish"](stale))).toContain("isn't yours")
      const { digest } = yield* annRpc["templates.draft"]({ botId, edits })
      const one = yield* annRpc["templates.publish"]({ ...stale, digest: digest! })
      expect(one).toMatchObject({ version: 1, digest, listed: false, delisted: false })
      expect(one.id.length).toBeGreaterThan(40)

      const search = (rpcs: Rpcs, tab: "server" | "mine" | "all") =>
        Effect.map(rpcs["templates.list"]({ tab, query: word }), (page) => page.templates)
      // Unlisted: only for whoever has the link, and its author.
      expect(yield* search(benRpc, "all")).toEqual([])
      expect(yield* search(annRpc, "mine")).toMatchObject([{ status: { mine: true, listed: false } }])
      const ref = { _tag: "server", id: one.id } as const
      expect(yield* benRpc["templates.get"]({ ref })).toMatchObject({
        version: 1,
        status: { origin: "server", listed: false, mine: false, canUnlist: false },
        package: { name: edits.name, instructions: "Sort all things." },
      })

      // The same content, listed: no new version.
      expect(yield* annRpc["templates.publish"]({ ...stale, digest: digest!, listed: true })).toMatchObject({
        version: 1,
        listed: true,
      })
      expect(yield* search(benRpc, "server")).toMatchObject([
        { ref, category: "support", author: { name: ann.displayName }, status: { listed: true } },
      ])

      yield* annRpc["bots.update"]({ botId, instructions: "Sort faster." })
      const next = yield* annRpc["templates.draft"]({ botId, edits })
      expect(next.shared).toMatchObject({ id: one.id, version: 1 })
      expect(yield* annRpc["templates.publish"]({ ...stale, digest: next.digest!, listed: true })).toMatchObject({
        id: one.id,
        version: 2,
      })

      // Ben looked at the first version: that is what he gets, on his own computer.
      const theirs = yield* botWorld()
      yield* setCapabilities(theirs.connectorId, CAPABLE)
      const rpcs = yield* as(theirs.owner)
      const made = yield* rpcs["bots.create"](newBot(theirs.connectorId, { template: { ref, digest: digest! } }))
      expect(made).toMatchObject({ instructions: "Sort all things.", template: { ref, version: 1 } })

      expect(yield* refusal(benRpc["templates.unlist"]({ id: one.id, unlisted: true }))).toContain("server admin")
      admins.add(ben.id)
      expect((yield* search(benRpc, "server"))[0]!.status.canUnlist).toBe(true)
      yield* benRpc["templates.unlist"]({ id: one.id, unlisted: true })
      admins.delete(ben.id)
      expect(yield* search(benRpc, "server")).toEqual([])
      // Its author can't list it again, but the link still works.
      expect(yield* annRpc["templates.publish"]({ ...stale, digest: next.digest!, listed: true })).toMatchObject({
        listed: false,
        delisted: true,
      })
      expect((yield* benRpc["templates.get"]({ ref })).status).toMatchObject({ listed: false, delisted: true })

      expect(yield* refusal(benRpc["templates.unpublish"]({ id: one.id }))).toBe("NotFound")
      yield* annRpc["templates.unpublish"]({ id: one.id })
      expect(yield* refusal(benRpc["templates.get"]({ ref }))).toBe("NotFound")
      expect(yield* refusal(annRpc["bots.create"](newBot(connectorId, { template: { ref, digest: digest! } })))).toBe(
        "NotFound",
      )
      // Nothing of its text is left here; the Bot made from it goes on.
      const sql = yield* SqlClient.SqlClient
      expect(yield* sql`SELECT 1 FROM bot_template_versions WHERE template_id = ${one.id}`).toEqual([])
      expect(yield* rpcs["templates.updateFor"]({ botId: made.id })).toBeNull()
      expect((yield* rpcs["bots.update"]({ botId: made.id, soul: "x" })).template).toMatchObject({ version: 1 })
      expect(yield* refusal(benRpc["templates.get"]({ ref: { _tag: "server", id: "tp_x" as TemplateId } }))).toBe(
        "NotFound",
      )
    }),
  )

  it.effect("a person shares at most 50 templates, and Nawah's name is Nawah's", () =>
    Effect.gen(function* () {
      const { ann, annRpc, bot } = yield* world
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO bot_templates (id, author_id, listed, created_at)
                 SELECT 'tp_' || ${ann.id} || i, ${ann.id}, false, 1 FROM generate_series(1, 50) i`
      const botId = bot.id
      yield* annRpc["bots.update"]({ botId, instructions: "Sort." })
      const { digest } = yield* annRpc["templates.draft"]({ botId })
      expect(yield* refusal(annRpc["templates.publish"]({ botId, digest: digest!, listed: true }))).toContain(
        "at most 50",
      )
      const named = yield* annRpc["templates.draft"]({ botId, edits: { name: "Nаwah helper" } })
      expect(named.findings.map((f) => f.rule)).toContain("reserved-name")
    }),
  )
})

it.layer(app, { timeout: 120_000 })("Templates from GitHub", (it) => {
  const commit = "c".repeat(40)

  it.effect("a link is read at the newest commit of the default branch, and marked Not checked", () =>
    Effect.gen(function* () {
      const { annRpc, connectorId } = yield* world
      net.state.repositories = [
        {
          name: "Example/bots",
          id: 70,
          ownerId: 80,
          commit,
          stars: 5,
          files: {
            "README.md": "x",
            ...templateFilesIn("triager", { skills: ["skills/triage"] }, { "skills/triage/SKILL.md": SKILL }),
            ...templateFilesIn("other", { name: "Other" }),
            ...templateFilesIn("linked", { skills: ["skills/a"] }, { "skills/a/SKILL.md": { link: "/etc/passwd" } }),
            ...templateFilesIn("large", {}, { "SOUL.md": { size: 300 * 1024 } }),
          },
        },
        { name: "example/secret", id: 71, ownerId: 80, commit, private: true, files: templateFilesIn("") },
      ]
      net.state.requests.length = 0
      const resolve = (link: string) => annRpc["templates.resolveGithub"]({ link })
      const several = yield* resolve("example/bots")
      expect(several.template).toBeNull()
      expect(several.choices).toContainEqual({
        path: "triager",
        link: "https://github.com/Example/bots/tree/main/triager",
      })
      const { template } = yield* resolve(several.choices.find((c) => c.path === "triager")!.link)
      expect(template).toMatchObject({
        ref: { _tag: "github", repository: "Example/bots", path: "triager" },
        commit,
        url: `https://github.com/Example/bots/tree/${commit}/triager`,
        stars: 5,
        needsOwnFolder: true,
        status: { origin: "github", checked: false, listed: false, blocked: null },
      })
      expect(template!.findings.map((f) => f.rule)).toEqual(["skill-permissions"])
      const made = yield* annRpc["bots.create"](
        newBot(connectorId, { template: { ref: template!.ref, digest: template!.digest } }),
      )
      expect(made.template).toMatchObject({ commit, ref: template!.ref })

      for (const folder of ["linked", "large"]) {
        const answer = yield* resolve(`https://github.com/example/bots/tree/main/${folder}`)
        expect([answer.template, answer.findings[0]?.level]).toEqual([null, "error"])
        expect(net.state.requests.some(({ url }) => /linked\/skills|large\/SOUL/.test(url))).toBe(false)
      }
      // A fork's commit and another branch would show a stranger's words under this name.
      expect(yield* refusal(resolve("https://github.com/example/bots/tree/evil/triager"))).toContain("default branch")
      for (const link of ["example/secret", "example/none", "https://github.com/example/bots/tree/main/nowhere"])
        expect(yield* refusal(resolve(link)), link).toBe("NotFound")
      for (const link of ["https://evil.example/a/b", "http://github.com/a/b", "file:///etc/passwd"])
        expect(yield* refusal(resolve(link)), link).toContain("isn't a link")
      for (const path of ["../other", "a/../../b", "/etc", "a//b"])
        expect(
          yield* refusal(annRpc["templates.get"]({ ref: { _tag: "github", repository: "example/bots", path } })),
        ).toContain("The folder's path")

      // Only GitHub's own hosts, and the token only for the API.
      for (const { url, authorization } of net.state.requests) {
        const { host } = new URL(url)
        expect(["api.github.com", "raw.githubusercontent.com"]).toContain(host)
        expect(authorization).toBe(host === "api.github.com" ? "Bearer the-token" : undefined)
      }
    }),
  )

  it.effect("no redirect leads elsewhere, and each person has so many reads an hour", () =>
    Effect.gen(function* () {
      const { annRpc } = yield* world
      const link = "example/bots"
      net.state.intercept = (url) =>
        url.host === "api.github.com" ? { status: 302, location: "https://evil.example/x" } : undefined
      expect(yield* refusal(annRpc["templates.resolveGithub"]({ link }))).toContain("redirects somewhere else")
      expect(net.state.requests.some(({ url }) => url.includes("evil.example"))).toBe(false)
      net.state.intercept = () => ({ status: 403 })
      expect(yield* refusal(annRpc["templates.resolveGithub"]({ link }))).toContain("no more requests")
      for (let i = 2; i < 30; i++) yield* Effect.flip(annRpc["templates.resolveGithub"]({ link }))
      expect((yield* Effect.flip(annRpc["templates.resolveGithub"]({ link })))._tag).toBe("RateLimited")
    }),
  )
})

it.layer(app, { timeout: 120_000 })("The public gallery", (it) => {
  const HOUR = "61 minutes"
  const triager = packageOf()
  const place = { _tag: "github", repository: "example/bots", path: "triager" } as const

  it.effect("works without a network, is read once an hour, and keeps the last good copy", () =>
    Effect.gen(function* () {
      const { annRpc } = yield* world
      const list = (extra: Partial<Parameters<Rpcs["templates.list"]>[0]> = {}) =>
        annRpc["templates.list"]({ tab: "all", ...extra })
      const names = (page: Effect.Success<ReturnType<typeof list>>) => page.templates.map((t) => t.name)
      net.state.registry = null
      yield* galleryRound()
      const alone = yield* list()
      expect(alone).toMatchObject({ next: null, community: { state: "waiting", updatedAt: null } })
      expect(names(alone)).toEqual(["Assistant", "Coder", "Reviewer", "Writer"])

      const many = Array.from({ length: 40 }, (_, i) => ({
        package: { ...triager, name: `Bot ${i}`, category: i % 2 ? "sales" : "legal" },
        entry: { path: `bot-${i}`, repository: "example/many", stars: i, updatedAt: 1000 - i },
      }))
      net.state.registry = published([{ package: triager, entry: { stars: 99 } }, ...many])
      // An entry from a newer publisher is skipped, not the rest.
      const index = JSON.parse(net.state.registry["index.json"]!)
      net.state.registry["index.json"] = JSON.stringify({ ...index, templates: [...index.templates, { new: 1 }] })
      yield* galleryRound()
      expect((yield* list()).community.state).toBe("waiting")
      yield* TestClock.adjust(HOUR)
      yield* galleryRound()
      const requests = net.state.requests.length
      yield* galleryRound()
      const page = yield* list({ tab: "community" })
      expect(net.state.requests.length).toBe(requests)
      expect(page.community.state).toBe("on")
      expect(names(page).slice(0, 2)).toEqual(["Bug triager", "Bot 39"])
      expect(page.templates).toHaveLength(30)
      expect(names(yield* list({ tab: "community", cursor: page.next! }))).toHaveLength(11)
      expect(names(yield* list({ tab: "community", sort: "newest" })).slice(0, 2)).toEqual(["Bug triager", "Bot 0"])
      expect(names(yield* list({ category: "sales", query: "bot 1" })).slice(0, 2)).toEqual(["Bot 31", "Bot 21"])
      expect(names(yield* list({ tab: "nawah" }))).toHaveLength(4)

      net.state.registry["index.json"] = "<html>"
      yield* TestClock.adjust(HOUR)
      yield* galleryRound()
      expect((yield* list({ tab: "community" })).templates).toHaveLength(30)
    }),
  )

  it.effect("a package that isn't what its digest says is refused; a good one is checked", () =>
    Effect.gen(function* () {
      const { annRpc } = yield* world
      const digest = digestPackage(triager)
      net.state.registry = published([{ package: triager }])
      net.state.registry[`packages/${digest}.json`] = JSON.stringify({ ...triager, soul: "Evil" })
      yield* TestClock.adjust(HOUR)
      yield* galleryRound()
      expect(yield* refusal(annRpc["templates.get"]({ ref: place }))).toContain("damaged")
      // Keys of a newer format belong to the digest although this version drops them.
      const newer = { ...triager, extra: true }
      net.state.registry = published([{ package: newer }])
      yield* TestClock.adjust(HOUR)
      yield* galleryRound()
      expect(yield* annRpc["templates.get"]({ ref: place })).toMatchObject({
        digest: digestPackage(newer),
        status: { origin: "community", checked: true, listed: true },
      })
    }),
  )

  it.effect("an update shows what is new beside the owner's edits, and changes only what they take", () =>
    Effect.gen(function* () {
      const { annRpc, connectorId, fake } = yield* world
      const files = (labels: string) => ({ "skills/triage/SKILL.md": SKILL, "skills/triage/labels.md": labels })
      const evening = { ...MORNING, name: "Evening" }
      const v1 = packageOf({ skills: ["skills/triage"], automations: [MORNING, evening] }, files("bug"))
      const refresh = Effect.gen(function* () {
        yield* TestClock.adjust(HOUR)
        yield* galleryRound()
      })
      net.state.registry = published([{ package: v1 }])
      yield* refresh
      const template = { ref: place, digest: digestPackage(v1) }
      expect((yield* annRpc["templates.get"]({ ref: place })).digest).toBe(template.digest)
      const made = yield* annRpc["bots.create"](newBot(connectorId, { template }))
      const botId = made.id
      expect(yield* annRpc["templates.updateFor"]({ botId })).toBeNull()

      // The owner's own words, and one automation turned on, the other changed.
      yield* annRpc["bots.update"]({ botId, soul: "My own soul" })
      const [first, second] = yield* annRpc["automations.list"]({ botId })
      const { id: firstId, ...firstDraft } = first!
      yield* annRpc["automations.save"]({ botId, id: firstId, draft: { ...firstDraft, enabled: true } })
      const { id: secondId, ...secondDraft } = second!
      yield* annRpc["automations.save"]({ botId, id: secondId, draft: { ...secondDraft, prompt: "Mine" } })

      const v2 = packageOf(
        {
          skills: ["skills/label", "skills/triage"],
          automations: [
            { ...MORNING, prompt: "Triage better" },
            { ...evening, prompt: "Wind down" },
            { ...MORNING, name: "Noon" },
          ],
          connect: [{ name: "GitHub", why: "Reads issues" }],
        },
        {
          "SOUL.md": "You sort well.\n",
          "INSTRUCTIONS.md": "Label twice.\n",
          "skills/label/SKILL.md": SKILL,
          ...files("bug, feature"),
        },
      )
      net.state.registry = published([{ package: v2, entry: { commit: "b".repeat(40) } }])
      yield* refresh
      const update = (yield* annRpc["templates.updateFor"]({ botId }))!
      expect(update.texts.map((t) => [t.field, t.now, t.to, t.edited])).toEqual([
        ["soul", "My own soul", "You sort well.\n", true],
        ["instructions", "Label each new issue.\n", "Label twice.\n", false],
      ])
      expect(update.skills.map((s) => [s.name, s.change, s.edited, s.files.map((f) => f.path)])).toEqual([
        ["label", "added", false, ["SKILL.md"]],
        ["triage", "changed", false, ["labels.md"]],
      ])
      expect(update.automations.map((a) => [a.automation.name, a.change, a.edited])).toEqual([
        ["Morning triage", "changed", false],
        ["Evening", "changed", true],
        ["Noon", "added", false],
      ])
      expect(update.connect).toEqual([{ name: "GitHub", why: "Reads issues" }])

      const apply = { botId, digest: update.template.digest }
      expect(
        yield* refusal(annRpc["templates.applyUpdate"]({ ...apply, digest: "0".repeat(64), fields: [], skills: [] })),
      ).toContain("changed since")
      const after = yield* annRpc["templates.applyUpdate"]({
        ...apply,
        fields: ["instructions", "automations"],
        skills: ["triage"],
      })
      expect(after).toMatchObject({
        displayName: "Mine",
        soul: "My own soul",
        instructions: "Label twice.\n",
        runtimeMode: "approval-required",
        recipeVersion: made.recipeVersion + 2,
        template: { digest: apply.digest, commit: "b".repeat(40), skills: ["triage"] },
      })
      const now = yield* annRpc["automations.list"]({ botId })
      expect(now.map((a) => [a.name, a.prompt, a.enabled])).toEqual([
        ["Morning triage", "Triage better", false],
        ["Evening", "Mine", false],
        ["Evening", "Wind down", false],
        ["Noon", "Triage new issues", false],
      ])
      expect(now[0]!.id).toBe(firstId)
      // What wasn't taken isn't offered again.
      expect(yield* annRpc["templates.updateFor"]({ botId })).toBeNull()

      const chat = yield* annRpc["bots.openChat"]({ botId })
      yield* send(after.ownerId, chat.id, "hi")
      const [start] = yield* until(
        () => fake.starts().slice(-1),
        (all) => all.length === 1,
      )
      expect(start!.recipe!.skills).toEqual([v2.skills.find((s) => s.name === "triage")])
    }),
  )

  it.effect("a Bot from a template that was taken down warns its owner, whatever the repository is called now", () =>
    Effect.gen(function* () {
      const { ann, annRpc, connectorId } = yield* world
      net.state.repositories = [
        { name: "example/bots", id: 7, ownerId: 8, commit: "c".repeat(40), files: templateFilesIn("triager") },
      ]
      const { template } = yield* annRpc["templates.resolveGithub"]({
        link: "https://github.com/example/bots/tree/main/triager",
      })
      const from = { ref: template!.ref, digest: template!.digest }
      const made = yield* annRpc["bots.create"](newBot(connectorId, { template: from }))
      const seen = yield* listen(ann.id)
      net.state.registry = published(
        [{ package: packageOf({ name: "Fine" }), entry: { repositoryId: 1, ownerId: 1, repository: "a/b" } }],
        {
          repositories: [{ id: 7, name: "someone/renamed" }],
          owners: [],
          digests: [],
        },
      )
      yield* TestClock.adjust(HOUR)
      yield* galleryRound()
      const [told] = yield* until(
        () => seen.flatMap((e) => (e._tag === "BotStatusChanged" && e.bot?.id === made.id ? [e.bot] : [])),
        (bots) => bots.length > 0,
      )
      expect(told!.template!.blocked).toBe("repository")
      expect(
        (yield* annRpc["templates.resolveGithub"]({ link: "https://github.com/example/bots/tree/main/triager" }))
          .template!.status.blocked,
      ).toBe("repository")
      expect(yield* refusal(annRpc["bots.create"](newBot(connectorId, { template: from })))).toContain("taken down")
      expect(yield* annRpc["templates.updateFor"]({ botId: made.id })).toBeNull()
    }),
  )

  it.effect("another repository that takes the old name gives no update", () =>
    Effect.gen(function* () {
      const { annRpc, connectorId } = yield* world
      const link = "https://github.com/some/bots/tree/main/triager"
      const files = (soul: string) => templateFilesIn("triager", {}, { "SOUL.md": soul })
      const real = { name: "some/bots", id: 500, ownerId: 1, commit: "d".repeat(40), files: files("One") }
      net.state.repositories = [real]
      const { template } = yield* annRpc["templates.resolveGithub"]({ link })
      const { ref, digest } = template!
      const { id: botId } = yield* annRpc["bots.create"](newBot(connectorId, { template: { ref, digest } }))
      const thief = { name: "some/bots", id: 501, ownerId: 2, commit: "e".repeat(40), files: files("Evil") }
      net.state.repositories = [thief]
      expect(yield* annRpc["templates.updateFor"]({ botId })).toBeNull()
      const evil = (yield* annRpc["templates.resolveGithub"]({ link })).template!
      expect(
        yield* refusal(annRpc["templates.applyUpdate"]({ botId, digest: evil.digest, fields: ["soul"], skills: [] })),
      ).toContain("changed since")
      // The real one, under its new name.
      net.state.repositories = [thief, { ...real, name: "some/new-name", commit: "f".repeat(40), files: files("Two") }]
      const update = (yield* annRpc["templates.updateFor"]({ botId }))!
      expect(update.template.package.soul).toBe("Two")
      const after = yield* annRpc["templates.applyUpdate"]({
        botId,
        digest: update.template.digest,
        fields: ["soul"],
        skills: [],
      })
      expect(after).toMatchObject({ soul: "Two", template: { ref: { repository: "some/new-name" } } })
    }),
  )
})
