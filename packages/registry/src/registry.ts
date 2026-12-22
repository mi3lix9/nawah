import {
  type BotTemplateManifest,
  type BotTemplatePackage,
  type RejectedTemplate,
  type TemplateBlocklist,
  type TemplateFinding,
  type TemplateIndexEntry,
  TemplateIndexEntry as TemplateIndexEntrySchema,
  templatePathProblem,
  type TemplateSource,
} from "@nawah/contracts"
import type { TemplateEntry } from "@nawah/templates"
import { Cause, Clock, Duration, Effect, Schema } from "effect"
import { GitHub, GitHubError, type Listing, type Repository } from "./GitHub.ts"
import { readTemplate, templateFolders } from "./readTemplate.ts"

export const TOPIC = "nawah-bot"
/** Raise it when the checks change, so that every repository is read again. */
export const SCAN_VERSION = 1

const MAX_PER_REPOSITORY = 50
/** In a repository so large that GitHub doesn't list it whole, each template costs many requests. */
const MAX_PER_HUGE_REPOSITORY = 5
const MAX_FINDINGS = 20
const REPOSITORY_TIMEOUT = Duration.minutes(3)
/** No repository is started after this, so there is time to publish before the workflow is stopped. */
const TIME_BUDGET = Duration.minutes(18)

/** What the job remembers about a repository to skip it while nothing was pushed. */
export const RepositoryState = Schema.Struct({
  id: Schema.Int,
  repository: Schema.String,
  pushedAt: Schema.NullOr(Schema.String),
  defaultBranch: Schema.String,
  commit: Schema.String,
})
export type RepositoryState = typeof RepositoryState.Type

export interface Gallery {
  readonly templates: ReadonlyArray<TemplateIndexEntry>
  readonly rejected: ReadonlyArray<RejectedTemplate>
  readonly repositories: ReadonlyArray<RepositoryState>
  /** Every listed template's package, by digest. */
  readonly packages: ReadonlyMap<string, BotTemplatePackage>
}

export const emptyGallery: Gallery = { templates: [], rejected: [], repositories: [], packages: new Map() }

interface Result {
  readonly templates: ReadonlyArray<{ readonly entry: TemplateIndexEntry; readonly package: BotTemplatePackage }>
  readonly rejected: ReadonlyArray<RejectedTemplate>
  readonly state: RepositoryState | null
}
const nothing: Result = { templates: [], rejected: [], state: null }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The folder's page on GitHub. */
export const folderUrl = (repository: string, commit: string, path: string): string => {
  const encoded = path.split("/").map((part) => encodeURIComponent(part).replaceAll("'", "%27"))
  return `https://github.com/${repository}/tree/${commit}${path === "" ? "" : `/${encoded.join("/")}`}`
}

/** Its keys are in the schema's order, as they are after reading an index: the same entry is the same text. */
export const indexEntry = (template: {
  readonly repository: string
  readonly path: string
  readonly commit: string
  readonly digest: string
  readonly package: BotTemplatePackage
  readonly stars: number | null
  readonly updatedAt: number
  readonly warnings: ReadonlyArray<TemplateFinding>
  readonly source: TemplateSource
}): TemplateIndexEntry => ({
  repository: template.repository,
  path: template.path,
  commit: template.commit,
  url: folderUrl(template.repository, template.commit, template.path),
  digest: template.digest,
  name: template.package.name,
  description: template.package.description,
  category: template.package.category,
  author: template.package.author,
  license: template.package.license ?? "",
  stars: template.stars,
  updatedAt: template.updatedAt,
  warnings: template.warnings.slice(0, MAX_FINDINGS),
  source: template.source,
})

/** Why the blocklist takes something out, or null. */
const blocked = (blocklist: TemplateBlocklist, repository: string, digest: string | null): string | null => {
  const owner = repository.split("/", 1)[0]!
  if (blocklist.owners.some((name) => same(name, owner))) return "Its owner is on the blocklist."
  if (blocklist.repositories.some((name) => same(name, repository))) return "The repository is on the blocklist."
  if (digest !== null && blocklist.digests.includes(digest)) return "This version is on the blocklist."
  return null
}

/** The folders a manifest needs listed when the whole repository can't be: its files' folders and its skills. */
const neededFolders = (manifest: BotTemplateManifest) => {
  const parents = [manifest.soul, manifest.instructions, manifest.photo].flatMap((path) =>
    path === undefined ? [] : [path.slice(0, Math.max(0, path.lastIndexOf("/")))],
  )
  return [
    ...[...new Set(["", ...parents])].map((folder) => ({ folder, recursive: false })),
    ...(manifest.skills ?? []).map((folder) => ({ folder, recursive: true })),
  ]
}

const joinPath = (folder: string, path: string) => (folder === "" ? path : path === "" ? folder : `${folder}/${path}`)

const inside = (folder: string, entries: ReadonlyArray<TemplateEntry>): ReadonlyArray<TemplateEntry> =>
  folder === ""
    ? entries
    : entries
        .filter(({ path }) => path.startsWith(`${folder}/`))
        .map((entry) => ({ ...entry, path: entry.path.slice(folder.length + 1) }))

/** Reads every template of one repository at a commit. */
const readRepository = Effect.fnUntraced(function* (
  repository: Repository,
  commit: string,
  previous: ReadonlyArray<TemplateIndexEntry>,
) {
  const github = yield* GitHub
  const name = repository.full_name
  const now = yield* Clock.currentTimeMillis
  const pushedAt = Date.parse(repository.pushed_at ?? "")
  const rejected: Array<RejectedTemplate> = []
  const reject = (path: string | null, reason: string, findings: ReadonlyArray<TemplateFinding> = []) =>
    void rejected.push({ repository: name, path, commit, reason, findings: findings.slice(0, MAX_FINDINGS) })

  const listing = yield* github.list(name, commit, "", { recursive: true })
  const root = listing.truncated ? yield* github.list(name, commit, "", { recursive: false }) : listing
  const entries = [...new Map([...listing.entries, ...root.entries].map((entry) => [entry.path, entry])).values()]
  let folders = templateFolders(entries)
  if (folders.length === 0) reject(null, "It has the topic, but no nawah-bot.json.")
  if (listing.truncated) reject(null, "It is too large to be searched whole, so some templates may be missing.")

  if (repository.fork && folders.length > 0) {
    const own = yield* ownFolders(repository, folders)
    if (own.length === 0) reject(null, "It is a fork without a template of its own.")
    folders = own
  }
  const most = listing.truncated ? MAX_PER_HUGE_REPOSITORY : MAX_PER_REPOSITORY
  if (folders.length > most) reject(null, `It has ${folders.length} templates. Only the first ${most} are listed.`)

  const listFolder = (folder: string, manifest: BotTemplateManifest) =>
    listing.truncated
      ? Effect.forEach(neededFolders(manifest), ({ folder: inner, recursive }) =>
          github.list(name, commit, joinPath(folder, inner), { recursive }).pipe(
            Effect.catchIf(
              (e) => e.reason === "gone",
              () => Effect.succeed<Listing>({ entries: [], truncated: false }),
            ),
            Effect.filterOrFail(
              (part) => !part.truncated,
              () => new GitHubError({ reason: "too-large", message: "The folder has too many files" }),
            ),
          ),
        ).pipe(
          Effect.map((parts) =>
            inside(
              folder,
              parts.flatMap((part) => part.entries),
            ),
          ),
        )
      : Effect.succeed(inside(folder, entries))

  const templates = yield* Effect.forEach(folders.slice(0, most), (path) =>
    Effect.gen(function* () {
      const problem = path === "" ? null : templatePathProblem(path)
      if (problem !== null) return reject(null, `The path of a template ${problem}.`)
      if (entries.find((entry) => entry.path === joinPath(path, "nawah-bot.json"))?.link === true)
        return reject(path, "Its nawah-bot.json is a link.")
      const checked = yield* readTemplate({
        list: (manifest) => listFolder(path, manifest),
        read: (file, maxBytes) => github.file(name, commit, joinPath(path, file), maxBytes),
      }).pipe(
        Effect.catchIf(
          (e) => e.reason === "too-large",
          () => Effect.succeed("too-large" as const),
        ),
      )
      if (checked === "too-large") return reject(path, "One of its files is too large.")
      if (checked.package === null) return reject(path, "It has errors.", checked.findings)
      const before = previous.find((entry) => entry.path === path && entry.digest === checked.digest)
      const entry = indexEntry({
        ...checked,
        repository: name,
        path,
        commit,
        stars: repository.stargazers_count,
        updatedAt: before?.updatedAt ?? (Number.isNaN(pushedAt) ? now : pushedAt),
        source: "community",
      })
      // An address too long for the index, for one.
      if (!Schema.is(TemplateIndexEntrySchema)(entry)) return reject(null, "The path of a template is too long.")
      return { entry, package: checked.package }
    }),
  )
  const state: RepositoryState = {
    id: repository.id,
    repository: name,
    pushedAt: repository.pushed_at,
    defaultBranch: repository.default_branch,
    commit,
  }
  return { templates: templates.flatMap((template) => template ?? []), rejected, state } satisfies Result
})

/** The templates a fork added: those whose folder has none in the repository it was forked from. */
const ownFolders = Effect.fnUntraced(function* (fork: Repository, folders: ReadonlyArray<string>) {
  const github = yield* GitHub
  const { parent } = yield* github.repository(fork.full_name)
  if (parent === undefined) return folders
  return yield* github.head(parent.full_name).pipe(
    Effect.flatMap((commit) => github.list(parent.full_name, commit, "", { recursive: true })),
    Effect.map((theirs) => {
      const taken = new Set(templateFolders(theirs.entries))
      return theirs.truncated ? [] : folders.filter((folder) => !taken.has(folder))
    }),
    // The original is gone, so nothing says whose they are.
    Effect.catchIf(
      (e) => e.reason === "gone",
      () => Effect.succeed(folders),
    ),
  )
})

/**
 * One run: searches GitHub, reads what changed since `previous` and answers the whole gallery anew. It doesn't fail.
 * What can't be read this time keeps its last good entry; only a clear answer that it is gone takes it out.
 */
export const updateGallery = Effect.fn("updateGallery")(function* (options: {
  readonly previous: Gallery
  /** Nawah's own and catalogue templates. */
  readonly seeds: ReadonlyArray<{ readonly entry: TemplateIndexEntry; readonly package: BotTemplatePackage }>
  readonly blocklist: TemplateBlocklist
  /** This repository: its templates are seeds already. */
  readonly ownRepository: string
}) {
  const github = yield* GitHub
  const { previous, blocklist } = options
  const deadline = (yield* Clock.currentTimeMillis) + Duration.toMillis(TIME_BUDGET)
  let rateLimited = false

  const community = previous.templates.filter((entry) => entry.source === "community")
  const entriesOf = (name: string) => community.filter((entry) => same(entry.repository, name))
  const keep = (state: RepositoryState, stars?: number): Result => ({
    templates: entriesOf(state.repository).flatMap((entry) => {
      const pkg = previous.packages.get(entry.digest)
      return pkg === undefined ? [] : [{ entry: stars === undefined ? entry : { ...entry, stars }, package: pkg }]
    }),
    rejected: previous.rejected.filter((entry) => same(entry.repository, state.repository)),
    state,
  })
  const states = new Map(previous.repositories.map((state) => [state.id, state]))

  /** Runs the work on one repository. Whatever goes wrong in it stays in it. */
  const guarded = <R>(
    name: string,
    before: RepositoryState | undefined,
    work: Effect.Effect<Result, GitHubError, R>,
  ) => {
    const last = before === undefined ? nothing : keep(before)
    return Effect.gen(function* () {
      if (rateLimited || (yield* Clock.currentTimeMillis) > deadline) return last
      return yield* work.pipe(
        Effect.timeoutOrElse({
          duration: REPOSITORY_TIMEOUT,
          orElse: () => Effect.fail(new GitHubError({ reason: "unavailable", message: "It took too long" })),
        }),
        Effect.catchCause((cause) => {
          const error = cause.reasons.find(Cause.isFailReason)?.error
          if (error?.reason === "rate-limited") rateLimited = true
          // Not the cause itself: it may quote the repository's files.
          return Effect.logWarning(`${name}: ${error?.message ?? "unexpected error"}; kept as it was`).pipe(
            Effect.as(last),
          )
        }),
      )
    })
  }

  const search = yield* github.search(TOPIC)
  const found = search.repositories.filter(
    (repository) =>
      !repository.private &&
      repository.disabled !== true &&
      !same(repository.full_name, options.ownRepository) &&
      blocked(blocklist, repository.full_name, null) === null,
  )

  const read = yield* Effect.forEach(
    found,
    (repository) => {
      const before = states.get(repository.id)
      const work = Effect.gen(function* () {
        const sameName = before?.repository === repository.full_name
        const unchanged =
          sameName && before.pushedAt === repository.pushed_at && before.defaultBranch === repository.default_branch
        if (unchanged) return keep(before, repository.stargazers_count)
        const commit = yield* github.head(repository.full_name)
        if (sameName && before.commit === commit)
          return keep(
            { ...before, pushedAt: repository.pushed_at, defaultBranch: repository.default_branch },
            repository.stargazers_count,
          )
        return yield* readRepository(repository, commit, entriesOf(before?.repository ?? repository.full_name))
      })
      return guarded(repository.full_name, before, work)
    },
    { concurrency: 4 },
  )

  // Repositories the search didn't answer. It can miss one that is still there, so each is asked for by name.
  const seen = new Set(search.repositories.map((repository) => repository.id))
  const missing = previous.repositories.filter(
    (state) => !seen.has(state.id) && blocked(blocklist, state.repository, null) === null,
  )
  const lookedUp = yield* Effect.forEach(
    missing,
    (state) => {
      if (!search.complete) return Effect.succeed(keep(state))
      const work = github.repository(state.repository).pipe(
        Effect.map((repository) => {
          const listed = repository.id === state.id && !repository.private && repository.topics.includes(TOPIC)
          return listed ? keep(state) : nothing
        }),
        Effect.catchIf(
          (e) => e.reason === "gone",
          () => Effect.succeed(nothing),
        ),
      )
      return guarded(state.repository, state, work)
    },
    { concurrency: 4 },
  )
  // Everything gone at once is more likely GitHub's trouble than the truth.
  const suspicious = found.length === 0 && missing.length > 1 && lookedUp.every((result) => result.state === null)
  if (suspicious) yield* Effect.logWarning("Every repository seems gone at once; kept them all")
  const results = [...read, ...(suspicious ? missing.map((state) => keep(state)) : lookedUp)]

  const candidates = [...options.seeds, ...results.flatMap((result) => result.templates)]
  const rejected = results.flatMap((result) => result.rejected)
  const listed = candidates.filter(({ entry }) => {
    const reason = blocked(blocklist, entry.repository, entry.digest)
    const { repository, path, commit } = entry
    if (reason !== null) rejected.push({ repository, path, commit, reason, findings: [] })
    return reason === null
  })
  const order = { nawah: 0, catalogue: 1, community: 2 }
  const key = (entry: { repository: string; path: string | null }) => `${entry.repository} ${entry.path ?? ""}`
  const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return {
    templates: listed
      .map(({ entry }) => entry)
      .sort((a, b) => order[a.source] - order[b.source] || byKey(key(a), key(b))),
    rejected: rejected.sort((a, b) => byKey(key(a), key(b)) || byKey(a.reason, b.reason)),
    repositories: results.flatMap((result) => result.state ?? []).sort((a, b) => a.id - b.id),
    packages: new Map(listed.map(({ entry, package: pkg }) => [entry.digest, pkg])),
  } satisfies Gallery
})
