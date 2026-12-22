import {
  type BotTemplateManifest,
  type BotTemplatePackage,
  MAX_TEMPLATE_FILE_BYTES,
  MAX_TEMPLATE_PHOTO_BYTES,
  TEMPLATE_MANIFEST_FILE,
  type TemplateFinding,
} from "@nawah/contracts"
import { hasErrors, isReservedName, type TemplateEntry, templateFiles } from "@nawah/templates"
import { Effect } from "effect"
import type { Scan, ScanError } from "./Scanner.ts"

/** The folders of a list of files that have a nawah-bot.json, nearest to the root first; "" is the root. */
export const templateFolders = (entries: ReadonlyArray<TemplateEntry>): ReadonlyArray<string> =>
  entries
    .filter(({ path }) => path === TEMPLATE_MANIFEST_FILE || path.endsWith(`/${TEMPLATE_MANIFEST_FILE}`))
    .map(({ path }) => path.slice(0, Math.max(0, path.length - TEMPLATE_MANIFEST_FILE.length - 1)))
    .sort((a, b) => a.split("/").length - b.split("/").length || (a < b ? -1 : 1))

export type CheckedTemplate =
  | {
      readonly package: BotTemplatePackage
      readonly digest: string
      readonly warnings: ReadonlyArray<TemplateFinding>
    }
  | { readonly package: null; readonly findings: ReadonlyArray<TemplateFinding> }

/** Only Nawah's own templates carry its name. */
const reservedNames = ({ name, author }: BotTemplatePackage): ReadonlyArray<TemplateFinding> =>
  Object.entries({ name, "author.name": author?.name ?? "" }).flatMap(([field, value]) => {
    const message = `"${field}" starts like Nawah's own name, which only its own templates may use.`
    if (!isReservedName(value)) return []
    return [{ level: "error", rule: "reserved-name", message, file: TEMPLATE_MANIFEST_FILE, line: null, field }]
  })

/**
 * Reads and checks one template for the gallery. `list` answers the files it may use, with paths inside its folder.
 * What the list already rules out (a link, a file that is too large) is never read.
 */
export const readTemplate = <E>(source: {
  readonly scan: Scan
  /** One of Nawah's own, which may carry its name. */
  readonly own?: boolean
  readonly list: (manifest: BotTemplateManifest) => Effect.Effect<ReadonlyArray<TemplateEntry>, E>
  readonly read: (path: string, maxBytes: number) => Effect.Effect<Uint8Array, E>
}): Effect.Effect<CheckedTemplate, E | ScanError> =>
  Effect.gen(function* () {
    const manifestFile = {
      path: TEMPLATE_MANIFEST_FILE,
      bytes: yield* source.read(TEMPLATE_MANIFEST_FILE, MAX_TEMPLATE_FILE_BYTES),
    }
    const manifest = yield* source.scan.parse(manifestFile.bytes)
    if (manifest === null) return { package: null, findings: (yield* source.scan.read([manifestFile])).findings }
    const files = templateFiles(manifest, yield* source.list(manifest))
    if (hasErrors(files.findings)) return { package: null, findings: files.findings }
    const read = yield* Effect.forEach(
      files.all,
      (path) =>
        source
          .read(path, path === files.photo ? MAX_TEMPLATE_PHOTO_BYTES : MAX_TEMPLATE_FILE_BYTES)
          .pipe(Effect.map((bytes) => ({ path, bytes }))),
      { concurrency: 4 },
    )
    const result = yield* source.scan.read([manifestFile, ...read])
    const reserved = result.package === null || source.own === true ? [] : reservedNames(result.package)
    const findings = [...reserved, ...result.findings, ...files.findings]
    if (result.package === null || result.digest === null || hasErrors(findings)) return { package: null, findings }
    return { package: result.package, digest: result.digest, warnings: findings }
  })
