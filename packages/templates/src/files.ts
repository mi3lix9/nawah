import type { BotTemplateManifest, TemplateFinding } from "@nawah/contracts"
import {
  MAX_TEMPLATE_BYTES,
  MAX_TEMPLATE_FILE_BYTES,
  MAX_TEMPLATE_FILES,
  MAX_TEMPLATE_PHOTO_BYTES,
  TEMPLATE_MANIFEST_FILE,
  templatePathProblem,
  TemplateSkillName,
} from "@nawah/contracts"
import { Schema } from "effect"
import { error, warning } from "./findings.ts"

/** One file of a template's folder. `link`: a symbolic link or a submodule, which a template can't use. */
export type TemplateFile =
  | { readonly path: string; readonly bytes: Uint8Array }
  | { readonly path: string; readonly text: string }
  | { readonly path: string; readonly link: true }

/** A file that may not have been read yet: what a folder or a git tree lists. */
export interface TemplateEntry {
  readonly path: string
  /** In bytes, when known. */
  readonly size?: number
  readonly link?: boolean
}

export interface SkillFolder {
  readonly name: string
  readonly folder: string
  readonly files: ReadonlyArray<string>
}

/** The files a manifest uses, by what they are for. Nothing else in the folder is read. */
export interface TemplateFiles {
  readonly soul: string | null
  readonly instructions: string | null
  readonly photo: string | null
  readonly license: string | null
  readonly skills: ReadonlyArray<SkillFolder>
  /** All of them, without the manifest. */
  readonly all: ReadonlyArray<string>
  readonly findings: ReadonlyArray<TemplateFinding>
}

const LICENSE_FILES = ["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENCE", "COPYING"]
const isSkillName = Schema.is(TemplateSkillName)

/** Paths that would leave the folder. One of them means the list wasn't made by git or by reading a folder. */
export const escapesFolder = (path: string): boolean =>
  path.startsWith("/") ||
  path.includes("\\") ||
  path.includes("\0") ||
  /^[A-Za-z]:/.test(path) ||
  path.split("/").includes("..")

const isDotFile = (path: string) => path.split("/").some((part) => part.startsWith("."))

/** Finds the files a manifest names and checks their paths, number and known sizes, before anything is read. */
export const templateFiles = (manifest: BotTemplateManifest, entries: ReadonlyArray<TemplateEntry>): TemplateFiles => {
  const findings: Array<TemplateFinding> = []
  const byPath = new Map(entries.map((entry) => [entry.path, entry]))
  const used = new Set<string>()

  const use = (entry: TemplateEntry, field: string | null): string | null => {
    const problem = templatePathProblem(entry.path)
    if (problem !== null) {
      findings.push(error("path", `The path ${problem}.`, { file: entry.path, field }))
      return null
    }
    if (entry.link === true) {
      findings.push(
        error("link", "Is a link or a submodule. Put the file itself in the folder.", { file: entry.path, field }),
      )
      return null
    }
    used.add(entry.path)
    return entry.path
  }
  const named = (field: "soul" | "instructions" | "photo") => {
    const path = manifest[field]
    if (path === undefined) return null
    const entry = byPath.get(path)
    if (entry !== undefined) return use(entry, field)
    findings.push(error("missing-file", `"${field}" names a file that isn't there.`, { file: path, field }))
    return null
  }

  const soul = named("soul")
  const instructions = named("instructions")
  const photo = named("photo")
  const licenseEntry = LICENSE_FILES.map((name) => byPath.get(name)).find((entry) => entry !== undefined)
  const license = licenseEntry === undefined ? null : use(licenseEntry, null)

  const folders = manifest.skills ?? []
  const names = new Set<string>()
  const skills = folders.flatMap((folder, i): ReadonlyArray<SkillFolder> => {
    const field = `skills[${i}]`
    const name = folder.slice(folder.lastIndexOf("/") + 1)
    if (!isSkillName(name)) {
      findings.push(
        error("field", "A skill's folder needs a name of lower-case letters, digits and dashes, 64 at most.", {
          field,
        }),
      )
      return []
    }
    if (names.has(name) || folders.some((other, n) => n !== i && folder.startsWith(`${other}/`))) {
      findings.push(error("field", "Two skills have the same name, or one is inside the other.", { field }))
      return []
    }
    names.add(name)
    const link = byPath.get(folder)
    if (link?.link === true) {
      use(link, field)
      return []
    }
    const files = entries
      .filter((entry) => entry.path.startsWith(`${folder}/`))
      .flatMap((entry) => {
        if (isDotFile(entry.path.slice(folder.length + 1)) && !escapesFolder(entry.path)) {
          findings.push(warning("hidden-file", "Is a hidden file, so it was left out.", { file: entry.path, field }))
          return []
        }
        return use(entry, field) ?? []
      })
    if (!files.includes(`${folder}/SKILL.md`)) {
      findings.push(error("missing-file", "The skill has no SKILL.md.", { file: `${folder}/SKILL.md`, field }))
      return []
    }
    return [{ name, folder, files }]
  })

  // Two names that are one file on macOS and Windows.
  const folded = new Map<string, string>()
  for (const path of used) {
    const key = path.normalize("NFC").toLowerCase()
    if (folded.has(key))
      findings.push(
        error("path", "Has the same name as another file, apart from upper and lower case.", { file: path }),
      )
    folded.set(key, path)
  }

  if (used.size + 1 > MAX_TEMPLATE_FILES)
    findings.push(error("too-many", `Uses ${used.size + 1} files. The most is ${MAX_TEMPLATE_FILES}.`))
  let total = byPath.get(TEMPLATE_MANIFEST_FILE)?.size ?? 0
  for (const path of used) {
    const size = byPath.get(path)?.size ?? 0
    const max = path === photo ? MAX_TEMPLATE_PHOTO_BYTES : MAX_TEMPLATE_FILE_BYTES
    if (size > max) findings.push(error("too-large", `Is larger than ${max / 1024} KB.`, { file: path }))
    total += size
  }
  if (total > MAX_TEMPLATE_BYTES) findings.push(error("too-large", "All files together are larger than 1 MB."))

  return { soul, instructions, photo, license, skills, all: [...used], findings }
}
