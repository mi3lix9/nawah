import {
  type BotTemplatePackage,
  MAX_TEMPLATE_FILE_BYTES,
  MAX_TEMPLATE_PHOTO_BYTES,
  TEMPLATE_MANIFEST_FILE,
  type TemplateFinding,
} from "@nawah/contracts"
import { hasErrors, parseManifest, readPackage, type TemplateEntry, templateFiles } from "@nawah/templates"
import { Effect } from "effect"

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

/**
 * Reads and checks one template for the gallery. `list` answers the files it may use, with paths inside its folder.
 * What the list already rules out (a link, a file that is too large) is never read.
 */
export const readTemplate = <E>(source: {
  readonly list: (
    manifest: NonNullable<ReturnType<typeof parseManifest>["manifest"]>,
  ) => Effect.Effect<ReadonlyArray<TemplateEntry>, E>
  readonly read: (path: string, maxBytes: number) => Effect.Effect<Uint8Array, E>
}): Effect.Effect<CheckedTemplate, E> =>
  Effect.gen(function* () {
    const manifestFile = {
      path: TEMPLATE_MANIFEST_FILE,
      bytes: yield* source.read(TEMPLATE_MANIFEST_FILE, MAX_TEMPLATE_FILE_BYTES),
    }
    const { manifest } = parseManifest(new TextDecoder().decode(manifestFile.bytes))
    if (manifest === null) return { package: null, findings: readPackage([manifestFile]).findings }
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
    const result = readPackage([manifestFile, ...read], { forGallery: true })
    const findings = [...result.findings, ...files.findings]
    if (result.package === null || result.digest === null || hasErrors(findings)) return { package: null, findings }
    return { package: result.package, digest: result.digest, warnings: findings }
  })
