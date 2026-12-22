import { type BotTemplatePackage, GithubCommit, GithubRepository, type TemplateIndexEntry } from "@nawah/contracts"
import { Effect, FileSystem, Path, Schema } from "effect"
import { readFolder } from "./check.ts"
import { indexEntry } from "./registry.ts"

export class SeedError extends Schema.TaggedError<SeedError>()("SeedError", { message: Schema.String }) {}

/** `source.json` in a converted catalogue: where each of its templates came from. */
const Catalogue = Schema.Struct({
  repository: GithubRepository,
  commit: GithubCommit,
  updatedAt: Schema.String,
  paths: Schema.Record(Schema.String, Schema.String),
})

/** The templates in `seed/`: ours, and those of other catalogues with a link to the original. */
export const loadSeeds = Effect.fn("loadSeeds")(function* (options: {
  readonly folder: string
  readonly ownRepository: string
  /** The commit this runs at. */
  readonly commit: string
  readonly now: number
  readonly previous: ReadonlyArray<TemplateIndexEntry>
}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  const read = Effect.fnUntraced(function* (folder: string) {
    const checked = yield* readFolder(path.join(options.folder, folder), { own: true })
    if (checked.package !== null) return checked
    // Ours to fix, so the job stops and says which.
    return yield* new SeedError({ message: `seed/${folder} has errors: ${checked.findings[0]?.message}` })
  })

  const seeds: Array<{ entry: TemplateIndexEntry; package: BotTemplatePackage }> = []
  for (const id of (yield* fs.readDirectory(path.join(options.folder, "nawah"))).sort()) {
    const checked = yield* read(`nawah/${id}`)
    const place = `packages/registry/seed/nawah/${id}`
    // The commit changes with every push; the entry only when its template does.
    const before = options.previous.find((e) => e.source === "nawah" && e.path === place && e.digest === checked.digest)
    const entry = indexEntry({
      ...checked,
      repository: options.ownRepository,
      path: place,
      commit: before?.commit ?? options.commit,
      repositoryId: null,
      ownerId: null,
      stars: null,
      updatedAt: before?.updatedAt ?? options.now,
      source: "nawah",
    })
    seeds.push({ entry, package: checked.package })
  }

  const catalogue = "grok-bot-templates"
  const source = yield* fs
    .readFileString(path.join(options.folder, catalogue, "source.json"))
    .pipe(Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Catalogue))))
  for (const [id, original] of Object.entries(source.paths)) {
    const checked = yield* read(`${catalogue}/${id}`)
    const entry = indexEntry({
      ...checked,
      repository: source.repository,
      path: original,
      commit: source.commit,
      repositoryId: null,
      ownerId: null,
      stars: null,
      updatedAt: Date.parse(source.updatedAt),
      source: "catalogue",
    })
    seeds.push({ entry, package: checked.package })
  }
  return seeds
})
