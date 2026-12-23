import { TEMPLATE_MANIFEST_FILE } from "@nawah/contracts"
import { digestPackage } from "./digest.ts"
import type { TemplateFile } from "./files.ts"
import { sortFindings } from "./findings.ts"
import { convertGrokTemplate } from "./grok.ts"
import { checkPackage, readPackage, type ReadTemplate } from "./read.ts"
import { scanPackage } from "./scan/index.ts"
import { decodeText } from "./text.ts"

const json = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const readText = (text: string): ReadTemplate => {
  const value = json(text)
  if (value === undefined) return convertGrokTemplate({ template: text })
  // Only a package has the text of its licence, even if it is null.
  if (typeof value !== "object" || value === null || !("licenseText" in value))
    return readPackage([{ path: TEMPLATE_MANIFEST_FILE, text }])
  const { package: pkg, findings } = checkPackage(value)
  if (pkg === null) return { package: null, digest: null, findings: sortFindings(findings) }
  return { package: pkg, digest: digestPackage(pkg), findings: scanPackage(pkg) }
}

const textOf = (file: TemplateFile) =>
  "text" in file ? file.text : "bytes" in file ? (decodeText(file.bytes) ?? "") : ""

/**
 * Reads what a person gives as a template: the text of one file (a package's JSON as Nawah downloads it, a
 * nawah-bot.json, or a Grok-style template.yaml), or the files of a folder, which may be inside another one.
 */
export const importTemplate = (input: string | ReadonlyArray<TemplateFile>): ReadTemplate => {
  if (typeof input === "string") return readText(input)
  const nearest = (name: string) =>
    input
      .filter(({ path }) => path === name || path.endsWith(`/${name}`))
      .sort((a, b) => a.path.split("/").length - b.path.split("/").length)[0]
  const manifest = nearest(TEMPLATE_MANIFEST_FILE)
  if (manifest !== undefined) {
    const folder = manifest.path.slice(0, -TEMPLATE_MANIFEST_FILE.length)
    return readPackage(
      input.flatMap((file) =>
        file.path.startsWith(folder) ? [{ ...file, path: file.path.slice(folder.length) }] : [],
      ),
    )
  }
  const grok = nearest("template.yaml")
  if (grok !== undefined) {
    const texts = (name: string) => input.filter(({ path }) => path.endsWith(name)).map(textOf)
    return convertGrokTemplate({ template: textOf(grok), skills: texts("skill.yaml"), routines: texts("routine.yaml") })
  }
  return input.length === 1 ? readText(textOf(input[0]!)) : readPackage(input)
}
