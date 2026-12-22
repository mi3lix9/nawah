import { constants } from "node:fs"
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rmdir, unlink } from "node:fs/promises"
import { basename, dirname, join, relative, sep } from "node:path"
import {
  type BotSkill,
  inertImports,
  MAX_TEMPLATE_BYTES,
  MAX_TEMPLATE_FILE_BYTES,
  MAX_TEMPLATE_FILES,
  type SkillPlace,
  templatePathCollision,
  type TemplateSkill,
  type TemplateSkillFile,
  TemplateSkillName,
  templateSkillPathProblem,
} from "@nawah/contracts"
import { decodeText, installedSkillFile } from "@nawah/templates"
import { Schema } from "effect"

// The skills of a Bot's template, as files in its own folder, and the other way round: reading a skill to share it.
// A template is a stranger's text and this is a person's computer, so every name and path is checked here again.

/**
 * The folders in a project that the providers of T3 Code 0.1.17 look for skills in: Claude, Cursor and OpenCode read the
 * first one; Codex, Antigravity and Cursor the second.
 */
export const SKILL_FOLDERS = [".claude/skills", ".agents/skills"] as const

/** What was written, so that nothing else is ever changed or removed. */
export const SKILLS_FILE = ".nawah-skills.json"
const Written = Schema.Struct({
  /** Of all the files and their text; null while they are being written. */
  digest: Schema.NullOr(Schema.String),
  /** Paths in the Bot's folder, with `/`. */
  files: Schema.Array(Schema.String),
  /** The skills that couldn't be written, and why, so the owner is told once. */
  skipped: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
})
type Written = typeof Written.Type

const isSkillName = Schema.is(TemplateSkillName)
const isMissing = (e: unknown) => ["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "")
const kindOf = (path: string) =>
  lstat(path).then(
    (s) => (s.isSymbolicLink() ? "link" : s.isDirectory() ? "folder" : "file"),
    (e) => (isMissing(e) ? null : Promise.reject(e)),
  )

/** Is this one of the paths `syncSkills` writes? What the list on disk says is checked too: an agent works beside it. */
const isOurs = (path: string): boolean =>
  SKILL_FOLDERS.some((folder) => {
    if (!path.startsWith(`${folder}/`)) return false
    const [name = "", ...rest] = path.slice(folder.length + 1).split("/")
    return isSkillName(name) && templateSkillPathProblem(rest.join("/")) === null
  })

const readWritten = async (dir: string): Promise<Written> => {
  const none = { digest: null, files: [] }
  const text = await readFile(join(dir, SKILLS_FILE), "utf8").catch(() => "")
  try {
    const written = Schema.decodeUnknownSync(Schema.fromJsonString(Written))(text)
    return { ...written, files: written.files.filter(isOurs) }
  } catch {
    return none
  }
}

/**
 * Writes beside the file and renames, so nobody sees half of it. A link in its place is replaced, not followed. The
 * text goes in only after the open file proved to be in this folder: an agent works beside it, and may swap a folder
 * for a link at any moment. After that a swap makes the rename fail, since what it renames isn't behind the link.
 */
export const writeAtomic = async (dir: string, path: string, text: string) => {
  const target = join(dir, path)
  const tmp = `${target}.${crypto.randomUUID()}.tmp`
  const file = await open(tmp, "wx", 0o644)
  try {
    const [opened, named] = [await file.stat(), await lstat(tmp)]
    const folder = await realpath(dirname(tmp))
    if (opened.ino !== named.ino || opened.dev !== named.dev || folder !== dirname(join(await realpath(dir), path)))
      throw new Error("A folder was replaced by a link")
    await file.writeFile(text)
    await rename(tmp, target)
  } catch (e) {
    await unlink(tmp).catch(() => {})
    throw e
  } finally {
    await file.close()
  }
}

/** Every folder on the way from the Bot's folder to a file in it, outermost first. */
const foldersOf = (path: string): ReadonlyArray<string> => {
  const parts = path.split("/").slice(0, -1)
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"))
}

/** Refuses a folder that is a link: what is written into it would land somewhere else. */
const requireFolders = async (dir: string, path: string, make: boolean): Promise<boolean> => {
  for (const folder of ["", ...foldersOf(path)]) {
    const full = join(dir, folder)
    const kind = await kindOf(full)
    if (kind === null && make) await mkdir(full)
    else if (kind === null) return false
    else if (kind !== "folder") throw new Error(`${full} isn't a folder, so nothing is written there`)
  }
  return true
}

/** Why a skill was left out. It names nothing on the computer: others in the Group read it too. */
const TAKEN = "its folder has a file Nawah didn't write"

const checkSkills = (skills: ReadonlyArray<TemplateSkill>) => {
  for (const { name, files } of skills) {
    const paths = files.map((file) => file.path)
    if (!isSkillName(name) || paths.some((path) => templateSkillPathProblem(path) !== null))
      throw new Error("The template has a skill with a name or a file that isn't allowed")
    if (templatePathCollision(paths) !== null) throw new Error(`Two files of the skill "${name}" have the same name`)
  }
  if (new Set(skills.map((s) => s.name)).size < skills.length) throw new Error("Two skills have the same name")
}

/** The skill's files as they are installed, SKILL.md last: half a skill isn't one. */
const installed = ({ name, files }: TemplateSkill): ReadonlyArray<readonly [string, string]> =>
  SKILL_FOLDERS.flatMap((folder) =>
    [...files]
      .sort((a, b) => Number(a.path === "SKILL.md") - Number(b.path === "SKILL.md"))
      .map(({ path, text }) => {
        const words =
          path === "SKILL.md" ? installedSkillFile(name, text) : /\.md$/i.test(path) ? inertImports(text) : text
        return [`${folder}/${name}/${path}`, words] as const
      }),
  )

export interface SyncedSkills {
  readonly wrote: boolean
  /** Skills that weren't written, by name, with why. Only when it is news: the turn goes on without them. */
  readonly skipped: Readonly<Record<string, string>>
}

/**
 * Makes the skills in the Bot's folder these, as far as it can. It changes only files it wrote itself, writes through no
 * link, and runs nothing. The files stay alone while the list is the same, so what the owner edits is kept until it
 * changes. A skill that can't be written is left out; it is tried again on each turn.
 */
export const syncSkills = async (dir: string, skills: ReadonlyArray<TemplateSkill>): Promise<SyncedSkills> => {
  checkSkills(skills)
  const before = await readWritten(dir)
  const nothing = { wrote: false, skipped: {} }
  if (skills.length === 0 && before.files.length === 0 && before.skipped === undefined) return nothing
  const files = new Map(skills.map((skill) => [skill.name, installed(skill)]))
  const wanted = new Set([...files.values()].flatMap((all) => all.map(([path]) => path)))
  const digest = new Bun.CryptoHasher("sha256").update(JSON.stringify([...files.values()].flat().sort())).digest("hex")
  const there = async (path: string) => (await kindOf(join(dir, path))) === "file"
  if (before.digest === digest && !before.skipped && (await Promise.all([...wanted].map(there))).every(Boolean))
    return nothing
  if ((await kindOf(dir)) !== "folder") throw new Error(`${dir} isn't a folder, so the Bot's skills can't be written`)

  /** A file of ours, also when only the case of its name is new: on many computers that is the same file. */
  const isKnown = async (path: string) => {
    if (before.files.includes(path)) return true
    const now = await lstat(join(dir, path))
    const others = before.files.filter((old) => old.toLowerCase() === path.toLowerCase())
    const stats = await Promise.all(others.map((old) => lstat(join(dir, old)).catch(() => null)))
    return stats.some((old) => old !== null && old.ino === now.ino && old.dev === now.dev)
  }
  const skipped: Record<string, string> = {}
  const fit: Array<readonly [string, ReadonlyArray<readonly [string, string]>]> = []
  for (const [name, all] of files) {
    let free = true
    for (const [path] of all) {
      // A folder of ours that becomes a file is emptied first.
      if (before.files.some((old) => old.startsWith(`${path}/`))) continue
      if ((await kindOf(join(dir, path))) !== null && !(await isKnown(path))) free = false
    }
    if (free) fit.push([name, all])
    else skipped[name] = TAKEN
  }

  const note = (written: Written) => writeAtomic(dir, SKILLS_FILE, `${JSON.stringify(written)}\n`)
  const kept = new Set(fit.flatMap(([, all]) => all.map(([path]) => path)))
  // Named first: what a crash leaves behind is still known to be ours.
  await note({ ...before, digest: null, files: [...new Set([...before.files, ...kept])] })
  const left = new Set<string>()
  for (const path of before.files) {
    if (kept.has(path)) continue
    try {
      if (!(await requireFolders(dir, path, false))) continue
      await unlink(join(dir, path)).catch((e) => (isMissing(e) ? undefined : Promise.reject(e)))
    } catch {
      // Behind a link now, or locked: it stays on the list and is tried again.
      left.add(path)
      continue
    }
    // Folders that are empty now; one with somebody else's file in it stays, and so do `.claude` and `.agents`.
    for (const folder of [...foldersOf(path)].reverse().slice(0, -2)) await rmdir(join(dir, folder)).catch(() => {})
  }
  for (const [name, all] of fit)
    try {
      for (const [path, text] of all) {
        await requireFolders(dir, path, true)
        await writeAtomic(dir, path, text)
      }
    } catch {
      skipped[name] = "its files can't be written in the Bot's folder"
      for (const [path] of all) left.add(path)
    }
  const any = Object.keys(skipped).length > 0
  await note({ digest, files: [...new Set([...kept, ...left])], ...(any ? { skipped } : {}) })
  const news = Object.entries(skipped).filter(([name, why]) => before.skipped?.[name] !== why)
  return { wrote: true, skipped: Object.fromEntries(news) }
}

// ---- reading a skill to share it ---------------------------------------------------------------------------

/** A skill as T3 Code lists it. */
export interface ListedSkill extends Pick<BotSkill, "name" | "description"> {
  /** Its SKILL.md; null: T3 didn't say. */
  readonly path: string | null
}

const isInside = (folder: string, path: string) => {
  const from = relative(folder, path)
  return from !== "" && from !== ".." && !from.startsWith(`..${sep}`) && !from.startsWith(sep)
}

/** Where a skill really is, links followed: one in the project that points at the home folder is the computer's. */
export const skillPlace = async (path: string | null, cwd: string, ownFolder: boolean): Promise<SkillPlace | null> => {
  if (path === null) return null
  const real = (p: string) => realpath(p).catch(() => p)
  return isInside(await real(cwd), await real(path)) ? (ownFolder ? "bot" : "project") : "computer"
}

const MAX_DEPTH = 8
/** Files and folders looked at: a skill's folder that has far more isn't one. */
const MAX_ENTRIES = 500
const MAX_LEFT_OUT = 50

/** Reads a file that is one, without following a link that takes its place. null: not UTF-8 text. */
const readTextFile = async (path: string): Promise<string | null> => {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const { size } = await file.stat()
    if (size > MAX_TEMPLATE_FILE_BYTES)
      throw new Error(`${basename(path)} is larger than ${MAX_TEMPLATE_FILE_BYTES / 1024} KB`)
    const bytes = Buffer.alloc(size)
    const { bytesRead } = await file.read(bytes, 0, size, 0)
    return decodeText(bytes.subarray(0, bytesRead))
  } finally {
    await file.close()
  }
}

/** The files of the skill whose SKILL.md is at `path`, within a template's limits. It follows no link in its folder. */
export const readSkill = async (
  path: string,
): Promise<{ files: ReadonlyArray<TemplateSkillFile>; leftOut: ReadonlyArray<string> }> => {
  const real = await realpath(path)
  if (basename(real) !== "SKILL.md") throw new Error("This skill isn't a folder with a SKILL.md")
  const root = dirname(real)
  const files: Array<TemplateSkillFile> = []
  const leftOut: Array<string> = []
  let entries = 0
  let total = 0
  const walk = async (folder: string, depth: number): Promise<void> => {
    for (const entry of (await readdir(join(root, folder), { withFileTypes: true })).sort((a, b) =>
      a.name < b.name ? -1 : 1,
    )) {
      if (++entries > MAX_ENTRIES) throw new Error("The skill's folder has too many files")
      const inside = folder === "" ? entry.name : `${folder}/${entry.name}`
      if (entry.isDirectory() && depth < MAX_DEPTH && !entry.name.startsWith(".")) {
        await walk(inside, depth + 1)
        continue
      }
      const text =
        entry.isFile() && templateSkillPathProblem(inside) === null ? await readTextFile(join(root, inside)) : null
      if (text === null) {
        leftOut.push(inside.slice(0, 200))
        continue
      }
      total += Buffer.byteLength(text)
      files.push({ path: inside, text })
      if (files.length > MAX_TEMPLATE_FILES) throw new Error(`The skill has more than ${MAX_TEMPLATE_FILES} files`)
      if (total > MAX_TEMPLATE_BYTES) throw new Error("The skill is larger than 1 MB")
    }
  }
  await walk("", 0)
  if (!files.some((file) => file.path === "SKILL.md")) throw new Error("The skill's SKILL.md can't be read")
  return { files, leftOut: leftOut.slice(0, MAX_LEFT_OUT) }
}
