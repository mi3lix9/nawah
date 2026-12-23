import type { BotTemplatePackage, TemplateFinding, TemplateFindingRule } from "@nawah/contracts"
import { inertImports, TEMPLATE_MANIFEST_FILE } from "@nawah/contracts"
import { error, sortFindings, warning } from "../findings.ts"
import { readSkillHead } from "../skillFile.ts"
import { fieldName } from "../text.ts"
import { writeTextFiles } from "../write.ts"
import { isScriptFile, pipesDownloadToShell, runsOnLoad } from "./commands.ts"
import { concealmentLines } from "./concealment.ts"
import { hiddenText } from "./hiddenText.ts"
import { findSecrets } from "./secrets.ts"

/** Findings of one rule in one file, after which the rest are left out: the first ones say enough. */
const MAX_PER_RULE = 5
/** Frontmatter keys that let a skill use tools without asking, or run commands around them. */
const PERMISSION_KEYS = new Set(["allowedtools", "tools", "hooks", "permissionmode", "permissions"])

/** Looks through text for what `scanFile` and a manifest's strings have in common. `counts`: found in the file so far. */
const scanText = (
  text: string,
  where: (line: number) => { file: string; line: number | null; field?: string },
  counts = new Map<TemplateFindingRule, number>(),
) => {
  const findings: Array<TemplateFinding> = []
  const add = (level: typeof error, rule: TemplateFindingRule, message: string, line: number) => {
    const count = (counts.get(rule) ?? 0) + 1
    counts.set(rule, count)
    if (count <= MAX_PER_RULE) findings.push(level(rule, message, where(line)))
  }

  const lines = text.split("\n")
  let command = ""
  let commandLine = 1
  lines.forEach((line, index) => {
    const number = index + 1
    for (const { kind } of findSecrets(line).slice(0, MAX_PER_RULE))
      add(error, "secret", `Contains what looks like a secret (${kind}). Remove it and make a new one.`, number)

    const hidden = hiddenText(line)
    if (hidden === "invisible") add(warning, "hidden-text", "Contains invisible characters.", number)
    if (hidden === "direction")
      add(warning, "hidden-text", "Contains characters that change the order text is shown in.", number)

    if (inertImports(line) !== line)
      add(
        warning,
        "file-import",
        "Points at a file with @, which some agents then read by themselves. Nawah stops that.",
        number,
      )
    if (runsOnLoad(line)) add(warning, "script", "Runs a command as soon as the skill is loaded.", number)

    // A command may go on after a backslash at the end of a line.
    if (command === "") commandLine = number
    const continues = line.endsWith("\\")
    command += continues ? `${line.slice(0, -1)} ` : line
    if (continues && index < lines.length - 1) return
    if (pipesDownloadToShell(command))
      add(warning, "pipe-to-shell", "Downloads something and runs it without anyone reading it.", commandLine)
    command = ""
  })
  for (const line of concealmentLines(text))
    add(warning, "hides-from-owner", "Tells the Bot to keep something from its owner.", line)
  return findings
}

/** Looks through one text file of a template. */
export const scanFile = (file: string, text: string): ReadonlyArray<TemplateFinding> => {
  const findings = scanText(text, (line) => ({ file, line }))
  if (findSecrets(file).length > 0) findings.push(error("secret", "The file's name looks like a secret.", { file }))
  if (isScriptFile(file, text)) findings.push(warning("script", "Contains code the Bot could run.", { file }))
  if (file === "SKILL.md" || file.endsWith("/SKILL.md")) {
    const { fields, lines } = readSkillHead(text)
    if (fields === null)
      findings.push(
        warning("skill-permissions", "What is between the --- lines at the top can't be read, so it is left out.", {
          file,
          line: 1,
        }),
      )
    if (typeof fields?.["description"] !== "string")
      findings.push(
        warning("skill-description", "Has no description at the top, so the Bot can't tell when to use the skill.", {
          file,
        }),
      )
    for (const key of Object.keys(fields ?? {}).filter((key) =>
      PERMISSION_KEYS.has(key.toLowerCase().replaceAll(/[^a-z]/g, "")),
    )) {
      const line = lines.findIndex((other) => other.includes(key))
      const message = `Asks to use tools without approval ("${key}"). Nawah leaves that out.`
      findings.push(warning("skill-permissions", message, { file, line: Math.max(0, line) + 2 }))
    }
  }
  return findings
}

const MAX_JSON_DEPTH = 12
/** A template of the most files, skills and automations has fewer. */
const MAX_JSON_VALUES = 5000
const MAX_JSON_KEY = 200

/** The strings in parsed JSON with where they are, or null when it is larger than any template: it isn't read then. */
export const jsonStrings = (
  value: unknown,
): ReadonlyArray<{ path: ReadonlyArray<string | number>; text: string }> | null => {
  const out: Array<{ path: ReadonlyArray<string | number>; text: string }> = []
  const queue: Array<{ path: ReadonlyArray<string | number>; value: unknown }> = [{ path: [], value }]
  for (let i = 0; i < queue.length; i++) {
    const next = queue[i]!
    if (typeof next.value === "string") out.push({ path: next.path, text: next.value })
    if (typeof next.value !== "object" || next.value === null) continue
    if (next.path.length >= MAX_JSON_DEPTH) return null
    for (const [key, child] of Object.entries(next.value)) {
      const step = Array.isArray(next.value) ? Number(key) : key
      if (queue.length >= MAX_JSON_VALUES || key.length > MAX_JSON_KEY) return null
      if (typeof step === "string") out.push({ path: next.path, text: step })
      queue.push({ path: [...next.path, step], value: child })
    }
  }
  return out
}

/** Looks through the values of nawah-bot.json after parsing, so an escape such as `\u202e` can't hide one. */
export const scanManifest = (value: unknown): ReadonlyArray<TemplateFinding> => {
  const counts = new Map<TemplateFindingRule, number>()
  return (jsonStrings(value) ?? []).flatMap(({ path, text }) =>
    scanText(text, () => ({ file: TEMPLATE_MANIFEST_FILE, line: null, field: fieldName(path) }), counts),
  )
}

/** Looks through a whole package, naming files as `writePackage` writes them. */
export const scanPackage = (pkg: BotTemplatePackage): ReadonlyArray<TemplateFinding> =>
  sortFindings(
    writeTextFiles(pkg).flatMap(({ path, text }) =>
      path === TEMPLATE_MANIFEST_FILE ? scanManifest(JSON.parse(text)) : scanFile(path, text),
    ),
  )
