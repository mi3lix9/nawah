import { lstat, mkdir, readFile, rename, rm } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { Handle, type Recipe, SUMMARY_HANDLE_PREFIX } from "@nawah/contracts"
import { Schema } from "effect"
import { syncSkills, writeAtomic } from "./skills.ts"

/** Where the Bots whose folder this computer keeps live: `~/.nawah/bots/<handle>/` (SPEC permissions §D "The recipe"). */
export const defaultBotsRoot = () => join(homedir(), ".nawah", "bots")

const NO_RECIPE: Recipe = { version: 0, soul: "", instructions: "" }

/** The folder of a Bot. The handle is checked first, so it can never name a path outside the root. */
export const botFolder = (root: string, handle: string): string => {
  if (!Schema.is(Handle)(handle)) throw new Error(`"${handle}" is not a Bot handle`)
  return join(root, handle)
}

/** The folder of a Bot's summaries: right in the root, by a name no Bot can have. */
export const isSummaryFolder = (root: string, folder: string): boolean =>
  dirname(folder) === resolve(root) && basename(folder).startsWith(SUMMARY_HANDLE_PREFIX)

/** Where Claude Code keeps a transcript of every session, one folder for each folder it ran in. */
export const claudeProjects = () => join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects")

/**
 * Removes Claude Code's transcripts of a summary folder: T3 deletes only its own copy of a thread. Claude names the
 * folder by the path, with a dash for all but letters and digits. Nothing else runs in a summary folder.
 */
export const forgetInClaude = (projects: string, summaryFolder: string): Promise<void> => {
  const name = resolve(summaryFolder).replace(/[^a-zA-Z0-9]/g, "-")
  if (!/-nawah-sum-[0-9a-z-]+$/.test(name)) return Promise.reject(new Error("Not a summary folder"))
  return rm(join(projects, name), { recursive: true, force: true })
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
 * The marker that tells which recipe the files hold: its version, a digest of `AGENTS.md`, and the Bot whose folder it
 * is, when the server said. It is written last: a half-written folder is written again.
 */
const VERSION_FILE = ".recipe-version"

const digestOf = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex").slice(0, 16)
const read = (path: string) => readFile(path, "utf8").catch(() => null)

/** Puts a file somebody else wrote beside its place, under a name no agent reads by itself. */
const setAside = async (dir: string, name: "AGENTS" | "CLAUDE") => {
  for (let n = 1; ; n++) {
    const aside = join(dir, `${name}.previous-${n}.md`)
    if (
      await lstat(aside).then(
        () => true,
        () => false,
      )
    )
      continue
    return rename(join(dir, `${name}.md`), aside)
  }
}

export interface WrittenFolder {
  readonly wrote: boolean
  /** The template's skills that were left out, by name, with why; only when it is news. */
  readonly skipped: Readonly<Record<string, string>>
}

/**
 * Puts the recipe in the Bot's own folder: creates it, and writes `AGENTS.md` and `CLAUDE.md` when the folder holds an
 * older version (or none). A folder at the same version is left alone, so a file the person edits in between is kept
 * until the Bot's recipe changes. The template's skills (`syncSkills`) go the same way.
 *
 * A folder of another Bot, which had this handle before, starts over: the skills Nawah wrote go, and `AGENTS.md` and
 * `CLAUDE.md` are written anew. If the person had changed them, they stay as `AGENTS.previous-1.md` and the like. So do
 * they the first time a folder from before Bots were named in it is used. Every other file stays where it is.
 */
export const writeBotFolder = async (dir: string, recipe: Recipe | null | undefined): Promise<WrittenFolder> => {
  const wanted = recipe ?? NO_RECIPE
  await mkdir(dir, { recursive: true })
  const agentsMd = renderAgentsMd(wanted)
  const version = String(wanted.version)
  const have = (await read(join(dir, VERSION_FILE)))?.trim() ?? null
  const [_version, haveDigest, haveBot] = have?.split(" ") ?? []
  const [agents, claude] = [await read(join(dir, "AGENTS.md")), await read(join(dir, "CLAUDE.md"))]
  const strange = wanted.botId !== undefined && haveBot !== wanted.botId

  if (strange) {
    if (agents !== null && agents !== agentsMd && digestOf(agents) !== haveDigest) await setAside(dir, "AGENTS")
    if (claude !== null && claude !== CLAUDE_MD) await setAside(dir, "CLAUDE")
  }
  // Another Bot's go first, so none of them is taken for one of this Bot's that is the same.
  if (strange && haveBot !== undefined) await syncSkills(dir, []).catch(() => {})
  const skills =
    wanted.skills === undefined
      ? { wrote: false, skipped: {} }
      : await syncSkills(dir, wanted.skills).catch(() => ({
          wrote: false,
          skipped: Object.fromEntries(wanted.skills!.map(({ name }) => [name, "the Bot's folder can't be written"])),
        }))

  const marker = [version, digestOf(agentsMd), ...(wanted.botId === undefined ? [] : [wanted.botId])].join(" ")
  // A server that doesn't name the Bot, or an older connector, which wrote the version alone.
  const same =
    have === marker || (wanted.botId === undefined && (have === version || have?.startsWith(`${marker} `) === true))
  if (agents !== null && !strange && same) return skills
  await writeAtomic(dir, "AGENTS.md", agentsMd)
  await writeAtomic(dir, "CLAUDE.md", CLAUDE_MD)
  // Last: the marker never says a version the files don't have.
  await writeAtomic(dir, VERSION_FILE, `${marker}\n`)
  return { ...skills, wrote: true }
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
