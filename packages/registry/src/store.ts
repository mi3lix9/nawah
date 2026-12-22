import {
  type BotTemplatePackage,
  decodeTemplateIndex,
  RejectedTemplates,
  type TemplateBlocklist,
  type TemplateIndex,
} from "@nawah/contracts"
import { verifyPackage } from "@nawah/templates"
import { Effect, FileSystem, Option, Path, Schema } from "effect"
import { emptyGallery, type Gallery, RepositoryState, SCAN_VERSION } from "./registry.ts"

// The published folder, which the workflow commits to the `registry` branch:
//   v1/index.json               every listed template and the blocklist
//   v1/rejected.json            what isn't listed, and why
//   v1/packages/<digest>.json   one package per digest
//   v1/state.json               the job's own notes: what it read last, to skip it while nothing changed

export class StoreError extends Schema.TaggedError<StoreError>()("StoreError", { message: Schema.String }) {}

const State = Schema.Struct({ scan: Schema.Int, repositories: Schema.Array(RepositoryState) })
const PACKAGE_FILE = /^([0-9a-f]{64})\.json$/

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * What the last run published. Nothing there yet is an empty gallery, but an index that can't be read is an error:
 * going on would replace a full gallery with an empty one.
 */
export const loadGallery = Effect.fn("loadGallery")(function* (out: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = (name: string) => path.join(out, "v1", name)
  const json = Effect.fnUntraced(function* (name: string) {
    return (yield* fs.exists(file(name))) ? parse(yield* fs.readFileString(file(name))) : undefined
  })

  const stored = yield* json("index.json")
  if (stored === undefined) return emptyGallery
  const decoded = decodeTemplateIndex(stored)
  if (decoded === null) return yield* new StoreError({ message: `${file("index.json")} isn't an index` })
  const { templates } = decoded.index
  const rejected = Option.getOrNull(Schema.decodeUnknownOption(RejectedTemplates)(yield* json("rejected.json")))
  const state = Option.getOrNull(Schema.decodeUnknownOption(State)(yield* json("state.json")))
  // Without it nobody knows which repositories the templates belong to, and a failed search would drop them all.
  if (state === null) return yield* new StoreError({ message: `${file("state.json")} can't be read` })

  const packages = new Map<string, BotTemplatePackage>()
  for (const { digest } of templates) {
    const pkg = verifyPackage(yield* json(`packages/${digest}.json`), digest)
    if (pkg !== null) packages.set(digest, pkg)
  }
  // Read again what was checked by older rules, or whose package or rejection isn't there any more.
  const broken = new Set(templates.filter((t) => !packages.has(t.digest)).map((t) => t.repository))
  const current = state.scan === SCAN_VERSION && rejected !== null && decoded.skipped === 0
  return {
    templates,
    rejected: rejected?.templates ?? [],
    repositories: state.repositories.map((repository) =>
      current && !broken.has(repository.repository) ? repository : { ...repository, pushedAt: null, commit: "" },
    ),
    packages,
  } satisfies Gallery
})

/** Writes the gallery. A file whose content stays the same keeps its time, so an hour without news changes nothing. */
export const saveGallery = Effect.fn("saveGallery")(function* (
  out: string,
  gallery: Gallery,
  blocklist: TemplateBlocklist,
  now: number,
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = path.join(out, "v1")
  const packages = path.join(root, "packages")
  yield* fs.makeDirectory(packages, { recursive: true })

  const write = Effect.fnUntraced(function* (name: string, content: Record<string, unknown>) {
    const file = path.join(root, name)
    const text = (generatedAt: unknown) => `${JSON.stringify({ schema: 1, generatedAt, ...content }, null, 1)}\n`
    const old = yield* fs.readFileString(file).pipe(Effect.orElseSucceed(() => ""))
    const before = (parse(old) as { generatedAt?: unknown } | null)?.generatedAt
    if (old !== text(before)) yield* fs.writeFileString(file, text(now))
  })

  // Packages first: an index never names one that isn't there.
  for (const [digest, pkg] of gallery.packages)
    yield* fs.writeFileString(path.join(packages, `${digest}.json`), `${JSON.stringify(pkg)}\n`)
  yield* write("index.json", {
    blocklist,
    templates: gallery.templates,
  } satisfies Omit<TemplateIndex, "schema" | "generatedAt">)
  yield* write("rejected.json", { templates: gallery.rejected })
  yield* write("state.json", { scan: SCAN_VERSION, repositories: gallery.repositories })
  for (const name of yield* fs.readDirectory(packages)) {
    const digest = PACKAGE_FILE.exec(name)?.[1]
    if (digest !== undefined && !gallery.packages.has(digest)) yield* fs.remove(path.join(packages, name))
  }
})
