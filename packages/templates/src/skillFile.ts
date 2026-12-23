import { inertImports } from "@nawah/contracts"
import { Result } from "effect"
import { Yaml } from "effect/encoding"

/** Longer than any honest one. */
const MAX_HEAD = 8 * 1024

export interface SkillHead {
  /** The keys of the front matter; empty without one, null when it can't be read. */
  readonly fields: Readonly<Record<string, unknown>> | null
  /** Its lines, for pointing at one. */
  readonly lines: ReadonlyArray<string>
  readonly body: string
}

/** Splits a SKILL.md into its front matter (the YAML between two `---` lines at the top) and the rest. */
export const readSkillHead = (text: string): SkillHead => {
  const opening = /^\s{0,200}---[^\S\n]{0,200}\n/.exec(text)?.[0]
  if (opening === undefined) return { fields: {}, lines: [], body: text }
  const closing = /\n---[^\S\n]{0,200}(?:\n|$)/.exec(`\n${text.slice(opening.length, opening.length + MAX_HEAD)}`)
  if (closing === null) return { fields: null, lines: [], body: text }
  const yaml = text.slice(opening.length, opening.length + Math.max(0, closing.index - 1))
  const parsed = Yaml.parse(yaml)
  const value = Result.isSuccess(parsed) ? parsed.success : undefined
  return {
    fields:
      value === null
        ? {}
        : typeof value === "object" && !Array.isArray(value)
          ? (value as Record<string, unknown>)
          : null,
    lines: yaml.split("\n"),
    body: text.slice(opening.length + closing.index + closing[0].length - 1),
  }
}

/** One line of plain text that no parser reads as the end of the front matter. */
const oneLine = (text: string) =>
  text
    .slice(0, 1024)
    .replaceAll(/[\s\p{Cc}\p{Cs}]+/gu, " ")
    .replaceAll(/-{3,}/g, "—")
    .trim()

/**
 * Text no provider runs while it loads the skill. Claude Code runs `` !`command` `` and what is in a block that opens
 * with ```` ```! ````; with a space in the opening it shows them to the agent like any other text. It also reads in the
 * files that `@path` names (`inertImports`).
 */
const inert = (text: string) => inertImports(text.replaceAll("```!", "``` !").replaceAll("!`", "! `"))

/**
 * The SKILL.md to install: `name` and `description` in front matter written anew, then the text. Every other key is
 * dropped, whichever way it was written, since some let a skill use tools without asking, and commands that would run
 * as the skill is loaded are made inert. The connector writes this file, never the template's own.
 */
export const installedSkillFile = (skillName: string, text: string): string => {
  const { fields, body } = readSkillHead(text)
  const description = typeof fields?.["description"] === "string" ? oneLine(fields["description"]) : ""
  return inert(
    `---\nname: ${skillName}\ndescription: ${JSON.stringify(description || skillName)}\n---\n\n${body.trimStart()}`,
  )
}
