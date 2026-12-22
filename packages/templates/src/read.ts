import {
  type BotTemplatePackage,
  MAX_TEMPLATE_BYTES,
  MAX_TEMPLATE_FILE_BYTES,
  MAX_TEMPLATE_FILES,
  MAX_TEMPLATE_PHOTO_BYTES,
  TEMPLATE_MANIFEST_FILE,
  type TemplateFinding,
  type TemplatePhoto,
} from "@nawah/contracts"
import { Result } from "effect"
import { Base64 } from "effect/encoding"
import { digestPackage } from "./digest.ts"
import { escapesFolder, type TemplateFile, templateFiles } from "./files.ts"
import { error, hasErrors, sortFindings } from "./findings.ts"
import { decodePackage, parseManifest } from "./manifest.ts"
import { jsonStrings, scanFile, scanManifest } from "./scan/index.ts"
import { byteLength, decodeText, encodeText, fieldName, isCleanText, normalizeText } from "./text.ts"
import { writeTextFiles } from "./write.ts"

export interface ReadTemplate {
  /**
   * null when the template can't be put together. A package can be here together with errors, such as a secret or a
   * missing licence, so its author can see what to fix: check `hasErrors(findings)` before sharing or making a Bot.
   */
  readonly package: BotTemplatePackage | null
  readonly digest: string | null
  readonly findings: ReadonlyArray<TemplateFinding>
}

const startsWith = (bytes: Uint8Array, signature: ReadonlyArray<number>, at = 0) =>
  signature.every((byte, i) => bytes[at + i] === byte)

const photoType = (bytes: Uint8Array): TemplatePhoto["mediaType"] | null => {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png"
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg"
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp"
  return null
}

const bytesOf = (file: TemplateFile): Uint8Array | null =>
  "bytes" in file ? file.bytes : "text" in file ? encodeText(file.text) : null

const textOf = (file: TemplateFile): string | null => {
  if ("bytes" in file) return decodeText(file.bytes)
  if (!("text" in file)) return null
  const text = normalizeText(file.text)
  return isCleanText(text) ? text : null
}

const byName =
  <A>(name: (a: A) => string) =>
  (a: A, b: A) =>
    name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0

/**
 * Reads a template from the files of its folder, whose paths are relative to it. Files the manifest doesn't name are
 * ignored, except a LICENSE beside it. `forGallery`: a missing licence is an error.
 */
export const readPackage = (
  files: ReadonlyArray<TemplateFile>,
  options: { readonly forGallery?: boolean } = {},
): ReadTemplate => {
  const fail = (findings: ReadonlyArray<TemplateFinding>) => ({
    package: null,
    digest: null,
    findings: sortFindings(findings),
  })
  const escaping = files.find((file) => escapesFolder(file.path))
  if (escaping !== undefined)
    return fail([error("path", "A file's path leaves the template's folder.", { file: escaping.path })])

  const byPath = new Map(files.map((file) => [file.path, file]))
  if (byPath.size < files.length) return fail([error("path", "Two files have the same path.")])
  const manifestFile = byPath.get(TEMPLATE_MANIFEST_FILE)
  if (manifestFile === undefined) return fail([error("missing-file", `There is no ${TEMPLATE_MANIFEST_FILE}.`)])
  const raw = textOf(manifestFile)
  if (raw === null) return fail([error("file-type", "Isn't a text file in UTF-8.", { file: TEMPLATE_MANIFEST_FILE })])

  const { manifest, json, findings: manifestFindings } = parseManifest(raw)
  const findings = [...manifestFindings, ...scanManifest(json)]
  if (manifest === null) return fail(findings)
  if (options.forGallery === true && manifest.license === undefined)
    findings.push(
      error("license", '"license" is missing. The gallery lists only templates that say how they may be used.', {
        file: TEMPLATE_MANIFEST_FILE,
        field: "license",
      }),
    )

  const used = templateFiles(
    manifest,
    files.map((file) => ({ path: file.path, size: bytesOf(file)?.length ?? 0, link: "link" in file })),
  )
  // Problems with the files themselves; what the scan finds doesn't keep the package from being shown.
  const broken = [...used.findings]
  const readText = (path: string): string => {
    const text = textOf(byPath.get(path)!)
    if (text === null) {
      broken.push(
        error("file-type", "Isn't a text file in UTF-8. Only the photo may be something else.", { file: path }),
      )
      return ""
    }
    findings.push(...scanFile(path, text))
    return text
  }
  if (hasErrors(broken)) return fail([...findings, ...broken])

  let photo: TemplatePhoto | null = null
  if (used.photo !== null) {
    const bytes = bytesOf(byPath.get(used.photo)!)!
    const mediaType = photoType(bytes)
    if (mediaType === null)
      broken.push(error("file-type", "Isn't a PNG, JPEG or WebP picture.", { file: used.photo, field: "photo" }))
    else photo = { mediaType, data: Base64.encode(bytes) }
  }
  const candidate: BotTemplatePackage = {
    schema: 1,
    name: manifest.name,
    description: manifest.description,
    category: manifest.category,
    license: manifest.license ?? null,
    licenseText: used.license === null ? null : readText(used.license),
    author: manifest.author ?? null,
    photo,
    soul: used.soul === null ? "" : readText(used.soul),
    instructions: used.instructions === null ? "" : readText(used.instructions),
    chatMode: manifest.chatMode ?? null,
    skills: used.skills
      .map((skill) => ({
        name: skill.name,
        files: skill.files
          .map((path) => ({ path: path.slice(skill.folder.length + 1), text: readText(path) }))
          .sort(byName((file) => file.path)),
      }))
      .sort(byName((skill) => skill.name)),
    automations: manifest.automations ?? [],
    connect: manifest.connect ?? [],
    firstTask: manifest.firstTask ?? null,
  }
  if (hasErrors(broken)) return fail([...findings, ...broken])
  const checked = checkPackage(candidate)
  findings.push(...broken, ...checked.findings)
  if (checked.package === null) return fail(findings)
  return { package: checked.package, digest: digestPackage(checked.package), findings: sortFindings(findings) }
}

/**
 * Checks a package that didn't come from `readPackage`, such as one put together from a Bot or sent by a client: its
 * fields, its limits and that its skills can be written to a folder. It doesn't scan: `scanPackage` does.
 */
export const checkPackage = (value: unknown): Pick<ReadTemplate, "package" | "findings"> => {
  const { value: pkg, findings } = decodePackage(value)
  if (pkg === null) return { package: null, findings }
  const problems: Array<TemplateFinding> = []
  if (pkg.soul.trim() === "" && pkg.instructions.trim() === "")
    problems.push(error("field", "The template needs a soul or instructions.", { field: "instructions" }))

  const unclean = jsonStrings(pkg)?.find(({ text }) => !isCleanText(text))
  if (unclean !== undefined)
    problems.push(error("field", "Has a character that can't be stored.", { field: fieldName(unclean.path) || null }))

  const files = writeTextFiles(pkg)
  const photoBytes = pkg.photo === null ? new Uint8Array() : Result.getOrNull(Base64.decode(pkg.photo.data))
  if (photoBytes === null || (pkg.photo !== null && photoType(photoBytes) !== pkg.photo.mediaType))
    problems.push(error("file-type", "The photo isn't a PNG, JPEG or WebP picture.", { field: "photo" }))
  let total = photoBytes?.length ?? 0
  if (total > MAX_TEMPLATE_PHOTO_BYTES)
    problems.push(error("too-large", `Is larger than ${MAX_TEMPLATE_PHOTO_BYTES / 1024} KB.`, { field: "photo" }))
  const names = new Set<string>()
  for (const { path, text } of files) {
    const size = byteLength(text)
    total += size
    if (size > MAX_TEMPLATE_FILE_BYTES)
      problems.push(error("too-large", `Is larger than ${MAX_TEMPLATE_FILE_BYTES / 1024} KB.`, { file: path }))
    const folded = path.normalize("NFC").toLowerCase()
    if (names.has(folded)) problems.push(error("path", "Two files have the same name.", { file: path }))
    names.add(folded)
  }
  if (files.length + (pkg.photo === null ? 0 : 1) > MAX_TEMPLATE_FILES)
    problems.push(error("too-many", `Uses more than ${MAX_TEMPLATE_FILES} files.`))
  if (total > MAX_TEMPLATE_BYTES) problems.push(error("too-large", "All files together are larger than 1 MB."))
  for (const { name, files: own } of pkg.skills)
    if (!own.some((file) => file.path === "SKILL.md"))
      problems.push(error("missing-file", "The skill has no SKILL.md.", { file: `skills/${name}/SKILL.md` }))
  return { package: problems.length === 0 ? pkg : null, findings: problems }
}

/**
 * A downloaded package, or null when its content isn't what `digest` stands for or it isn't a valid package. Give it
 * the parsed JSON as it came: a package from a newer publisher keeps its digest although its new keys are dropped.
 */
export const verifyPackage = (json: unknown, digest: string): BotTemplatePackage | null => {
  try {
    return digestPackage(json) === digest ? checkPackage(json).package : null
  } catch {
    // Nested so deeply that it can't be walked.
    return null
  }
}
