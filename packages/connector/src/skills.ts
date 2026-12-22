import { constants } from "node:fs"
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rmdir, unlink } from "node:fs/promises"
import { basename, dirname, join, relative, sep } from "node:path"
import {
  type BotSkill,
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

/** Writes beside the file and renames, so nobody sees half of it. A link in its place is replaced, not followed. */
const writeAtomic = async (path: string, text: string) => {
  const tmp = `${path}.${crypto.randomUUID()}.tmp`
  const file = await open(tmp, "wx", 0o644)
  try {
    await file.writeFile(text)
  } finally {
    await file.close()
  }
  await rename(tmp, path).catch(async (e) => {
    await unlink(tmp).catch(() => {})
    throw e
  })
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
    else if (kind !== "folder") throw new Error(`${full} isn't a folder, so the Bot's skills can't be written there`)
  }
  return true
}

/**
 * Makes the skills in the Bot's folder exactly these. It changes only files it wrote itself, writes through no link, and
 * runs nothing. The files stay alone while the list is the same, so what the owner edits is kept until it changes.
 */
export const syncSkills = async (dir: string, skills: ReadonlyArray<TemplateSkill>): Promise<boolean> => {
  const wanted = new Map<string, string>()
  for (const { name, files } of skills) {
    const paths = files.map((file) => file.path)
    if (!isSkillName(name) || paths.some((path) => templateSkillPathProblem(path) !== null))
      throw new Error("The template has a skill with a name or a file that isn't allowed")
    if (templatePathCollision(paths) !== null) throw new Error(`Two files of the skill "${name}" have the same name`)
    for (const folder of SKILL_FOLDERS)
      for (const { path, text } of files)
        wanted.set(`${folder}/${name}/${path}`, path === "SKILL.md" ? installedSkillFile(name, text) : text)
  }
  if (new Set(skills.map((s) => s.name)).size < skills.length) throw new Error("Two skills have the same name")

  const before = await readWritten(dir)
  if (wanted.size === 0 && before.files.length === 0) return false
  const digest = new Bun.CryptoHasher("sha256").update(JSON.stringify([...wanted].sort())).digest("hex")
  const there = async (path: string) => (await kindOf(join(dir, path))) === "file"
  if (before.digest === digest && (await Promise.all([...wanted.keys()].map(there))).every(Boolean)) return false

  const ours = new Set(before.files)
  for (const { name } of skills)
    for (const folder of SKILL_FOLDERS) {
      const prefix = `${folder}/${name}`
      const known = before.files.some((path) => path.startsWith(`${prefix}/`))
      if (!known && (await kindOf(join(dir, prefix))) !== null)
        throw new Error(
          `${join(dir, prefix)} is a skill Nawah didn't write. Rename or remove it to use the template's.`,
        )
    }
  for (const path of wanted.keys()) {
    // A folder of ours that becomes a file is emptied first.
    if (ours.has(path) || before.files.some((old) => old.startsWith(`${path}/`))) continue
    if ((await kindOf(join(dir, path))) !== null)
      throw new Error(`${join(dir, path)} is a file Nawah didn't write. Rename or remove it to use the template's.`)
  }

  const note = (written: Written) => writeAtomic(join(dir, SKILLS_FILE), `${JSON.stringify(written)}\n`)
  if ((await kindOf(dir)) !== "folder") throw new Error(`${dir} isn't a folder, so the Bot's skills can't be written`)
  // Named first: what a crash leaves behind is still known to be ours.
  await note({ digest: null, files: [...new Set([...before.files, ...wanted.keys()])] })
  for (const path of before.files) {
    if (wanted.has(path) || !(await requireFolders(dir, path, false).catch(() => false))) continue
    await unlink(join(dir, path)).catch((e) => (isMissing(e) ? undefined : Promise.reject(e)))
    // Folders that are empty now; one with somebody else's file in it stays, and so do `.claude` and `.agents`.
    for (const folder of [...foldersOf(path)].reverse().slice(0, -2)) await rmdir(join(dir, folder)).catch(() => {})
  }
  for (const [path, text] of wanted) {
    await requireFolders(dir, path, true)
    await writeAtomic(join(dir, path), text)
  }
  await note({ digest, files: [...wanted.keys()] })
  return true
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
