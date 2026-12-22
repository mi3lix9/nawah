import { type TemplateAuthor, type TemplateTrigger, TEMPLATE_MANIFEST_FILE } from "@nawah/contracts"
import { Effect, Option, Result, Schema } from "effect"
import { Yaml } from "effect/encoding"
import type { TemplateFile } from "./files.ts"
import { error } from "./findings.ts"
import { type ReadTemplate, readPackage } from "./read.ts"

// Converts a Grok-style template (`template.yaml`, with its skills and routine as YAML files beside it) into a Nawah
// template. Its fields become a soul, instructions in Markdown, skills, a paused automation and what to connect. Text
// that names a Grok-only path or feature is reworded where a fixed rule can do it, and left out where none can.

const Texts = Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([])))
const OptionalText = Schema.optionalKey(Schema.NullOr(Schema.String))

const GrokTemplate = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  category: OptionalText,
  tagline: OptionalText,
  job: Schema.String,
  soul: OptionalText,
  sources: Texts,
  working_style: Texts,
  deliverable: OptionalText,
  approval_ask: Texts,
  approval_never: Texts,
  never: Texts,
  no_data: OptionalText,
  first_task: OptionalText,
  plugins: Texts,
  skills: Texts,
  routine: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ id: OptionalText, cadence: OptionalText, skill: OptionalText })),
  ),
  handoffs: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.Struct({ to: Schema.String, when: Schema.String })))),
})

const GrokSkill = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  when_to_use: Schema.String,
  inputs: Texts,
  sequence: Texts,
  validate: OptionalText,
  returns: OptionalText,
  approval: OptionalText,
})
type GrokSkill = typeof GrokSkill.Type

const GrokRoutine = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  owner: Schema.String,
  cadence: Schema.String,
  prompt: OptionalText,
})
type GrokRoutine = typeof GrokRoutine.Type

export interface GrokSource {
  /** The text of template.yaml. */
  readonly template: string
  /** The texts of the skill.yaml and routine.yaml files it may use; others are ignored. */
  readonly skills?: ReadonlyArray<string>
  readonly routines?: ReadonlyArray<string>
  /** Names of the Bots it hands work to, by id. A handoff to a Bot that isn't here is left out. */
  readonly bots?: Readonly<Record<string, string>>
  readonly author?: TemplateAuthor
  readonly license?: { readonly name: string; readonly text: string }
  /** Leave out any sentence with one of these words, for what the fixed rules can't know. */
  readonly omit?: ReadonlyArray<string>
}

export interface ConvertedTemplate extends ReadTemplate {
  /** The folder to save: empty when it couldn't be converted. */
  readonly files: ReadonlyArray<TemplateFile>
  /** What was left out, by field. */
  readonly dropped: ReadonlyArray<string>
}

const MAX_YAML = 64 * 1024

const CATEGORIES: Record<string, string> = { ops: "operations", creator: "writing", meta: "bots" }

/** Why a service is worth connecting, in the words shown to the new owner. */
const SERVICES: Record<string, string> = {
  GitHub: "Reads the repositories, issues, pull requests and checks you name",
  Gmail: "Reads the mail it works from and writes drafts",
  "Google Calendar": "Reads the meetings and times it works around",
  "Google Docs": "Reads and drafts the documents you name",
  "Google Drive": "Reads the files and exports you name",
  LinkedIn: "Reads public profiles for research",
  Notion: "Reads the pages you name and writes drafts",
  Slack: "Reads the channels you name",
  X: "Reads public posts",
}

/** Rewordings that keep the meaning. Every quantifier is bounded, so a long text can't make one slow. */
const REWORDINGS: ReadonlyArray<readonly [RegExp, string]> = [
  [/ via Settings → Plugins/g, ""],
  [/^\/workspace clones/, "Clones in your folder"],
  [/\/workspace\/([\w./-]{1,80}\w\/?)/g, "`$1` in your folder"],
  [/\ba \/workspace file\b/g, "a file in your folder"],
  [/\bor \/workspace file\b/g, "or the file in your folder"],
  [/\/workspace\b/g, "your folder"],
  [/\ba workspace file\b/g, "a file in your folder"],
  [/\(workspace file\)/g, "(a file in your folder)"],
  [/\bthe shared computer\b/g, "this computer"],
  [/\bin the Bot timezone\b/g, "in your time zone"],
  [/\bas the (\w{1,40}) plugin allows\b/g, "as your $1 access allows"],
  [/\b([A-Z]\w{0,40}) plugin(?: access)?\b/g, "$1 access"],
  [/\bplugin(s?)\b/g, "service$1"],
  [/\bRoutines\b/g, "Automations"],
  [/\broutines\b/g, "automations"],
  [/\broutine text\b/g, "automation prompts"],
  [/\ba routine\b/g, "an automation"],
  [/\broutine\b/g, "automation"],
  [/\bPROFILE\b/g, "profile"],
  [/\bIn week one never\b/g, "Never"],
  [/\bWeek one never clicks\b/g, "Never click"],
  [/ in week one\b/g, ""],
  [/^Week one is draft: y/, "Y"],
]

/** What only exists in Grok: its product, documentation, files, settings and autonomy levels. */
const GROK_ONLY = /\bgrok|\bx\.ai\b|\bSettings →|\bL[0-3]\b|\b(?:START|PROFILE|SPEC)\.md\b|^Week one is draft\.$/i

/** Joins the lines of a folded YAML text and rewords it sentence by sentence; null when nothing is left. */
const neutral = (raw: string, omit: ReadonlyArray<string>): { text: string | null; dropped: boolean } => {
  const sentences = raw
    .trim()
    .split(/\s+/)
    .join(" ")
    .split(/(?<=[.!?]) (?=[A-Z"'`/])/)
  const kept = sentences
    .map((sentence) => REWORDINGS.reduce((text, [from, to]) => text.replace(from, to), sentence))
    .filter((s) => !GROK_ONLY.test(s) && !omit.some((word) => s.toLowerCase().includes(word.toLowerCase())))
  return { text: kept.length === 0 ? null : kept.join(" "), dropped: kept.length < sentences.length }
}

const capital = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1)
const bullets = (items: ReadonlyArray<string>) => items.map((item) => `- ${item}`).join("\n")
const sections = (parts: ReadonlyArray<readonly [title: string, body: string | null]>) =>
  parts.flatMap(([title, body]) => (body === null || body === "" ? [] : [`## ${title}\n\n${body}`])).join("\n\n")

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
/** `weekdays 09:00 in the Bot timezone`, `Mondays 10:00`, `daily 07:30`; null for anything else. */
export const cadenceTrigger = (cadence: string): TemplateTrigger | null => {
  const match = /^(\w{5,10}) ([01]\d|2[0-3]):([0-5]\d)(?: in the Bot timezone)?$/i.exec(cadence.trim())
  if (match === null) return null
  const word = match[1]!.toLowerCase()
  const day = DAYS.indexOf(word.replace(/s$/, ""))
  const days =
    word === "weekdays" || word === "weeknights"
      ? [1, 2, 3, 4, 5]
      : word === "daily"
        ? [0, 1, 2, 3, 4, 5, 6]
        : day >= 0
          ? [day]
          : null
  return days === null ? null : { _tag: "weekly", days, time: `${match[2]}:${match[3]}` }
}

const parseYaml = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, yaml: string): S["Type"] | null => {
  if (yaml.length > MAX_YAML) return null
  const parsed = Yaml.parse(yaml)
  return Result.isFailure(parsed) ? null : Option.getOrNull(Schema.decodeUnknownOption(schema)(parsed.success))
}

/** Converts one template. `package` is null, with findings, when the YAML isn't a Grok-style template. */
export const convertGrokTemplate = (source: GrokSource): ConvertedTemplate => {
  const grok = parseYaml(GrokTemplate, source.template)
  if (grok === null)
    return {
      package: null,
      digest: null,
      findings: [error("manifest", "Isn't a Grok-style template: it needs an id, a name and a job.")],
      files: [],
      dropped: [],
    }
  const dropped: Array<string> = []
  const one = (field: string, raw: string | null | undefined): string | null => {
    if (raw == null) return null
    const { text, dropped: some } = neutral(raw, source.omit ?? [])
    if (some) dropped.push(text === null ? field : `${field} (part)`)
    return text
  }
  const many = (field: string, items: ReadonlyArray<string>) =>
    items.flatMap((item, i) => one(`${field}[${i}]`, item) ?? [])

  const known = (source.skills ?? []).flatMap((yaml) => parseYaml(GrokSkill, yaml) ?? [])
  const skills = grok.skills.flatMap((id): ReadonlyArray<GrokSkill> => {
    const skill = known.find((s) => s.id === id)
    if (skill === undefined) dropped.push(`skills: ${id} (its file isn't here)`)
    return skill === undefined ? [] : [skill]
  })
  const skillFile = (skill: GrokSkill): TemplateFile => {
    const field = (name: string) => `skill ${skill.id}: ${name}`
    const when = one(field("when_to_use"), skill.when_to_use) ?? skill.name
    const steps = many(field("sequence"), skill.sequence)
    const body = sections([
      ["What you need", bullets(many(field("inputs"), skill.inputs))],
      ["Steps", steps.map((step, i) => `${i + 1}. ${step}`).join("\n")],
      ["Check the result", one(field("validate"), skill.validate)],
      ["What to return", one(field("returns"), skill.returns)],
      ["What needs approval", one(field("approval"), skill.approval)],
    ])
    // A JSON string is a YAML string.
    const head = `---\nname: ${skill.id}\ndescription: ${JSON.stringify(when)}\n---`
    return { path: `skills/${skill.id}/SKILL.md`, text: `${head}\n\n# ${skill.name}\n\n${body}\n` }
  }

  const routines = (source.routines ?? []).flatMap((yaml): ReadonlyArray<GrokRoutine> => {
    const routine = parseYaml(GrokRoutine, yaml)
    return routine !== null && routine.owner === grok.id ? [routine] : []
  })
  const written = grok.routine == null ? routines[0] : routines.find((r) => r.id === grok.routine?.id)
  const cadence = grok.routine?.cadence ?? written?.cadence ?? null
  const when = cadence === null ? null : cadenceTrigger(cadence)
  const routineSkill = skills.find((s) => s.id === grok.routine?.skill)
  const prompt =
    one("routine.prompt", written?.prompt) ??
    `Use the ${routineSkill?.id ?? skills[0]?.id ?? "right"} skill for everything since your last run. If a source is missing, say so and stop.`
  const automations = when === null ? [] : [{ name: written?.name ?? routineSkill?.name ?? grok.name, prompt, when }]

  const never = [
    ...grok.approval_never,
    // "Do not merge" under a "Never" heading reads as "merge".
    ...grok.never.map((rule) => rule.replace(/^(?:do not|don't|never) /i, "")),
  ].map(capital)
  const handoffs = (grok.handoffs ?? []).flatMap(({ to, when }) => {
    const name = source.bots?.[to]
    const text = name === undefined ? null : one(`handoffs: ${to}`, when)
    if (name === undefined) dropped.push(`handoffs: ${to}`)
    return text === null ? [] : [`${name}: ${text.slice(0, 1).toLowerCase()}${text.slice(1)}`]
  })
  const instructions = `# ${grok.name}\n\n${one("job", grok.job) ?? ""}\n\n${sections([
    ["Sources", bullets(many("sources", grok.sources))],
    ["How you work", bullets(many("working_style", grok.working_style).map(capital))],
    ["What you deliver", one("deliverable", grok.deliverable)],
    ["Ask your owner before", bullets(many("approval_ask", grok.approval_ask).map(capital))],
    ["Never", bullets([...new Set(many("never", never).map(capital))])],
    ["When something is missing", one("no_data", grok.no_data)],
    ["Schedule", cadence === null || when !== null ? null : one("routine.cadence", `Meant to run: ${cadence}.`)],
    [
      "Work for another Bot",
      handoffs.length === 0
        ? null
        : `If the Bot named here is in the Group, hand over to it. If not, tell your owner.\n\n${bullets(handoffs)}`,
    ],
  ])}\n`

  const soul = one("soul", grok.soul)
  const firstTask = one("first_task", grok.first_task)
  const manifest = {
    schema: 1,
    name: grok.name,
    description: one("tagline", grok.tagline) ?? one("job", grok.job)?.slice(0, 300) ?? grok.name,
    category: CATEGORIES[grok.category ?? ""] ?? grok.category ?? "assistant",
    ...(source.license === undefined ? {} : { license: source.license.name }),
    ...(source.author === undefined ? {} : { author: source.author }),
    ...(soul === null ? {} : { soul: "SOUL.md" }),
    instructions: "INSTRUCTIONS.md",
    ...(skills.length === 0 ? {} : { skills: skills.map((s) => `skills/${s.id}`) }),
    ...(automations.length === 0 ? {} : { automations }),
    ...(grok.plugins.length === 0
      ? {}
      : { connect: grok.plugins.map((name) => ({ name, why: SERVICES[name] ?? "The template works with it" })) }),
    ...(firstTask === null ? {} : { firstTask }),
  }
  const files: ReadonlyArray<TemplateFile> = [
    { path: TEMPLATE_MANIFEST_FILE, text: `${JSON.stringify(manifest, null, 2)}\n` },
    ...(soul === null ? [] : [{ path: "SOUL.md", text: `${soul}\n` }]),
    { path: "INSTRUCTIONS.md", text: instructions },
    ...skills.map(skillFile),
    ...(source.license === undefined ? [] : [{ path: "LICENSE", text: source.license.text }]),
  ]
  const read = readPackage(files)
  return { ...read, files: read.package === null ? [] : files, dropped }
}
