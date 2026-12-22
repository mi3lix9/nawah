import {
  BotTemplateManifest,
  BotTemplatePackage,
  MAX_INSTRUCTIONS,
  MAX_SOUL,
  MAX_TEMPLATE_AUTOMATIONS,
  MAX_TEMPLATE_CONNECT,
  MAX_TEMPLATE_FILE_BYTES,
  MAX_TEMPLATE_FILES,
  MAX_TEMPLATE_SKILLS,
  TEMPLATE_CATEGORIES,
  TEMPLATE_MANIFEST_FILE,
  type TemplateFinding,
  templatePathProblem,
} from "@nawah/contracts"
import { Exit, Cause, Option, Schema, SchemaIssue } from "effect"
import { error, warning } from "./findings.ts"
import { jsonStrings } from "./scan/index.ts"
import { byteLength, fieldName, isCleanText, normalizeText } from "./text.ts"

/** What each field takes, in the author's words. Schema's own messages repeat the value, which may be a secret. */
const TAKES: Record<string, string> = {
  schema: "must be 1",
  name: "needs 1 to 60 characters",
  description: "needs 1 to 300 characters",
  category: "needs a category in lower-case letters, such as engineering",
  license: "needs the short name of a licence, such as MIT",
  author: "needs a name",
  "author.name": "needs 1 to 80 characters",
  "author.url": "needs a link that starts with https://",
  photo: "needs a path to a PNG, JPEG or WebP file",
  soul: `needs at most ${MAX_SOUL} characters in a file it names`,
  instructions: `needs at most ${MAX_INSTRUCTIONS} characters in a file it names`,
  chatMode: "must be threads or single",
  skills: `needs a list of at most ${MAX_TEMPLATE_SKILLS} folders`,
  "skills[]": "needs a path to a folder with a SKILL.md",
  "skills[].name": "needs lower-case letters, digits and dashes, 64 at most",
  "skills[].files": `needs at most ${MAX_TEMPLATE_FILES} files with different names`,
  "skills[].files[].path": "isn't a file name a skill may have",
  "skills[].files[].text": "needs text",
  automations: `needs a list of at most ${MAX_TEMPLATE_AUTOMATIONS} automations`,
  "automations[]": "needs a name, a prompt and when",
  "automations[].name": "needs 1 to 60 characters",
  "automations[].prompt": "needs 1 to 4000 characters",
  "automations[].when":
    "must be once, weekly, interval or check-in, with that trigger's own settings. Other triggers need a room or a Connection, which a template can't have",
  connect: `needs a list of at most ${MAX_TEMPLATE_CONNECT} services`,
  "connect[]": "needs a name and why",
  "connect[].name": "needs 1 to 60 characters",
  "connect[].why": "needs 1 to 300 characters",
  firstTask: "needs 1 to 4000 characters",
}

const valueAt = (value: unknown, path: ReadonlyArray<PropertyKey>): unknown =>
  path.reduce<unknown>((v, key) => (v as Record<PropertyKey, unknown> | null | undefined)?.[key], value)

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1({ leafHook: () => "", checkHook: () => "" })

/** One finding per field a schema refuses. `namesFiles`: the soul and the like are paths, not the text itself. */
const refused = (issue: SchemaIssue.Issue, value: unknown, namesFiles: boolean): ReadonlyArray<TemplateFinding> => {
  const seen = new Set<string>()
  return formatIssue(issue).issues.flatMap(({ path }) => {
    let keys = (path ?? []).map((key) => (typeof key === "object" ? key.key : key))
    const pattern = () => fieldName(keys).replaceAll(/\[\d+\]/g, "[]")
    while (keys.length > 0 && TAKES[pattern()] === undefined) keys = keys.slice(0, -1)
    const field = fieldName(keys)
    if (seen.has(field)) return []
    seen.add(field)
    if (keys.length === 0) return [error("manifest", "Isn't a list of fields.", { file: TEMPLATE_MANIFEST_FILE })]
    const at = valueAt(value, keys)
    const isPath = namesFiles && typeof at === "string" && /^(photo|soul|instructions|skills\[\])$/.test(pattern())
    const pathProblem = isPath ? templatePathProblem(at) : null
    const message =
      at === undefined
        ? `"${field}" is missing.`
        : pathProblem !== null
          ? `The path in "${field}" ${pathProblem}.`
          : `"${field}" ${TAKES[pattern()]}.`
    return [error(pathProblem === null ? "field" : "path", message, { file: TEMPLATE_MANIFEST_FILE, field })]
  })
}

const decodeWith =
  <S extends typeof BotTemplateManifest | typeof BotTemplatePackage>(schema: S, namesFiles: boolean) =>
  (value: unknown): { value: S["Type"] | null; findings: ReadonlyArray<TemplateFinding> } => {
    const strings = jsonStrings(value)
    const tooMuch = "Has too many values, a very long field name, or is nested too deeply."
    if (strings === null)
      return { value: null, findings: [error("manifest", tooMuch, { file: TEMPLATE_MANIFEST_FILE })] }
    const unclean = strings.find(({ text }) => !isCleanText(text))
    if (unclean !== undefined) {
      const where = { file: TEMPLATE_MANIFEST_FILE, field: fieldName(unclean.path) || null }
      return { value: null, findings: [error("field", "Has a character that can't be stored.", where)] }
    }
    const exit = Schema.decodeUnknownExit(schema)(value, { errors: "all" }) as Exit.Exit<S["Type"], Schema.SchemaError>
    if (Exit.isSuccess(exit)) return { value: exit.value, findings: [] }
    const failure = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
    const findings = failure === undefined ? [] : refused(failure.issue, value, namesFiles)
    return {
      value: null,
      findings:
        findings.length > 0 ? findings : [error("manifest", "Can't be read.", { file: TEMPLATE_MANIFEST_FILE })],
    }
  }

export const decodeManifest = decodeWith(BotTemplateManifest, true)
export const decodePackage = decodeWith(BotTemplatePackage, false)

export interface ParsedManifest {
  /** null when an error keeps it from being used. */
  readonly manifest: BotTemplateManifest | null
  /** The parsed JSON, for scanning; null when it isn't JSON. */
  readonly json: unknown
  readonly findings: ReadonlyArray<TemplateFinding>
}

const file = TEMPLATE_MANIFEST_FILE

/** Reads nawah-bot.json. */
export const parseManifest = (raw: string): ParsedManifest => {
  const fail = (finding: TemplateFinding) => ({ manifest: null, json: null, findings: [finding] })
  if (byteLength(raw) > MAX_TEMPLATE_FILE_BYTES)
    return fail(error("too-large", `Is larger than ${MAX_TEMPLATE_FILE_BYTES / 1024} KB.`, { file }))
  let json: unknown
  try {
    json = JSON.parse(normalizeText(raw))
  } catch {
    return fail(error("manifest", "Isn't valid JSON.", { file }))
  }
  if (typeof json !== "object" || json === null || Array.isArray(json))
    return fail(error("manifest", "Isn't a list of fields.", { file }))
  const { value: manifest, findings: refusals } = decodeManifest(json)
  const findings = [...refusals]
  for (const key of Object.keys(json)
    .filter((key) => !(key in BotTemplateManifest.fields))
    .slice(0, 10))
    findings.push(warning("unknown-field", "Isn't part of a template, so it is ignored.", { file, field: key }))
  if (manifest !== null && !(TEMPLATE_CATEGORIES as ReadonlyArray<string>).includes(manifest.category))
    findings.push(
      warning("category", `Isn't one of the gallery's categories: ${TEMPLATE_CATEGORIES.join(", ")}.`, {
        file,
        field: "category",
      }),
    )
  return { manifest, json, findings }
}
