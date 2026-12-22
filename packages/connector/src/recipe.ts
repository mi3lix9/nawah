import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { Handle, type Recipe } from "@nawah/contracts"
import { Schema } from "effect"
import { syncSkills } from "./skills.ts"

/** Where the Bots whose folder this computer keeps live: `~/.nawah/bots/<handle>/` (SPEC permissions §D "The recipe"). */
export const defaultBotsRoot = () => join(homedir(), ".nawah", "bots")

const NO_RECIPE: Recipe = { version: 0, soul: "", instructions: "" }

/** The folder of a Bot. The handle is checked first, so it can never name a path outside the root. */
export const botFolder = (root: string, handle: string): string => {
  if (!Schema.is(Handle)(handle)) throw new Error(`"${handle}" is not a Bot handle`)
  return join(root, handle)
}

/** `AGENTS.md`: the soul, then the instructions. Every provider T3 runs reads this file or `CLAUDE.md`. */
export const renderAgentsMd = (recipe: Recipe): string => {
  const parts: Array<string> = []
  if (recipe.soul.trim() !== "") parts.push(`## Soul\n\n${recipe.soul.trim()}`)
  if (recipe.instructions.trim() !== "") parts.push(`## Instructions\n\n${recipe.instructions.trim()}`)
  return `# Bot instructions\n\n${parts.join("\n\n")}\n`
}

/** `CLAUDE.md` only points at `AGENTS.md`, so the two never differ. */
export const CLAUDE_MD = "@AGENTS.md\n"

/**
 * The marker that tells which recipe the files hold: its version and a digest of `AGENTS.md`, since another Bot that
 * takes the handle later starts at version 1 too. It is written last: a half-written folder is written again.
 */
const VERSION_FILE = ".recipe-version"

/**
 * Puts the recipe in the Bot's own folder: creates it, and writes `AGENTS.md` and `CLAUDE.md` when the folder holds an
 * older version (or none). Answers whether it wrote. A folder at the same version is left alone, so a file the person
 * edits in between is kept until the Bot's recipe changes. The template's skills (`syncSkills`) go the same way.
 */
export const writeBotFolder = async (dir: string, recipe: Recipe | null | undefined): Promise<boolean> => {
  const wanted = recipe ?? NO_RECIPE
  await mkdir(dir, { recursive: true })
  const skillsWritten = wanted.skills === undefined ? false : await syncSkills(dir, wanted.skills)
  const agentsMd = renderAgentsMd(wanted)
  const version = String(wanted.version)
  const marker = `${version} ${new Bun.CryptoHasher("sha256").update(agentsMd).digest("hex").slice(0, 16)}`
  const have = await readFile(join(dir, VERSION_FILE), "utf8").then(
    (s) => s.trim(),
    () => null,
  )
  const present = await readFile(join(dir, "AGENTS.md"), "utf8").then(
    () => true,
    () => false,
  )
  // An older connector wrote the version alone.
  if (present && (have === marker || have === version)) return skillsWritten
  await writeFile(join(dir, "AGENTS.md"), agentsMd)
  await writeFile(join(dir, "CLAUDE.md"), CLAUDE_MD)
  // Atomic last step: the marker never says a version the files don't have.
  const tmp = join(dir, `${VERSION_FILE}.tmp`)
  await writeFile(tmp, `${marker}\n`)
  await rename(tmp, join(dir, VERSION_FILE))
  return true
}

/**
 * In a project the person picked nothing is written: the recipe goes in front of the first message of a T3 thread,
 * as a "Bot instructions" block, then a rule, then the message.
 */
export const promptWithRecipe = (recipe: Recipe | null | undefined, text: string): string => {
  if (!recipe || (recipe.soul.trim() === "" && recipe.instructions.trim() === "")) return text
  const body = [recipe.soul.trim(), recipe.instructions.trim()].filter((p) => p !== "").join("\n\n")
  return `# Bot instructions\n\n${body}\n\n---\n\n${text}`
}
