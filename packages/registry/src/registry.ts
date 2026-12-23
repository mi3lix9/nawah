import {
  type BotTemplateManifest,
  type BotTemplatePackage,
  type RejectedTemplate,
  templateBlock,
  type TemplateBlocklist,
  type TemplateFinding,
  type TemplateIndexEntry,
  TemplateIndexEntry as TemplateIndexEntrySchema,
  templatePathProblem,
  type TemplateSource,
} from "@nawah/contracts"
import { findSecrets, type TemplateEntry, templateFolders } from "@nawah/templates"
import { Cause, Clock, Duration, Effect, Schema } from "effect"
import { capRejected, type Listed, withinCaps } from "./caps.ts"
import { GitHub, GitHubError, type Listing, type Repository, RequestBudget } from "./GitHub.ts"
import { readTemplate } from "./readTemplate.ts"
import { Scanner } from "./Scanner.ts"

export const TOPIC = "nawah-bot"
/** Raise it when the checks change, so that every repository is read again. */
export const SCAN_VERSION = 2

const MAX_PER_REPOSITORY = 50
/** In a repository so large that GitHub doesn't list it whole, each template costs many requests. */
const MAX_PER_HUGE_REPOSITORY = 5
/** Repositories of one owner read in one run, so that no one can take up all of it. */
const MAX_READ_PER_OWNER = 10
const MAX_FINDINGS = 10
/** Requests one repository may cost. An ordinary one takes two, and one for each file. */
const requestBudget = () => ({ api: 40, files: 500 })
const REPOSITORY_TIMEOUT = Duration.minutes(3)
/** No repository is started after this, so there is time to publish before the workflow is stopped. */
const TIME_BUDGET = Duration.minutes(18)

const HOUR = Duration.toMillis(Duration.hours(1))
const DAY = 24 * HOUR
const WEEK = 7 * DAY
/** After the first failure two hours, then twice as long each time, up to a week. */
const backoff = (failures: number) => Math.min(HOUR * 2 ** failures, WEEK)

/** What the job remembers about a repository, so as not to read it while nothing was pushed. */
export const RepositoryState = Schema.Struct({
  id: Schema.Int,
  ownerId: Schema.Int,
  repository: Schema.String,
  pushedAt: Schema.NullOr(Schema.String),
  defaultBranch: Schema.String,
  /** null: it has none, or was never read. */
  commit: Schema.NullOr(Schema.String),
  /** When reading it was last tried. */
  readAt: Schema.Int,
  /** How often in a row that failed. */
  failures: Schema.Int,
  /** When to read it again although nothing was pushed: after a failure, or when something of it was left out. */
  nextAt: Schema.NullOr(Schema.Int),
  /** When it was last asked for by name because the search left it out. */
  lookedUpAt: Schema.NullOr(Schema.Int),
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
  readonly templates: ReadonlyArray<Listed>
  readonly rejected: ReadonlyArray<RejectedTemplate>
  readonly state: RepositoryState | null
}
const nothing: Result = { templates: [], rejected: [], state: null }

/** The folder's page on GitHub. */
export const folderUrl = (repository: string, commit: string, path: string): string => {
  const encoded = path.split("/").map((part) => encodeURIComponent(part).replaceAll("'", "%27"))
  return `https://github.com/${repository}/tree/${commit}${path === "" ? "" : `/${encoded.join("/")}`}`
}

/** Its keys are in the schema's order, as they are after reading an index: the same entry is the same text. */
export const indexEntry = (template: {
  readonly repository: string
  readonly repositoryId: number | null
  readonly ownerId: number | null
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
  repositoryId: template.repositoryId,
  ownerId: template.ownerId,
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

const BLOCKED = {
  owner: "Its owner is on the blocklist.",
  repository: "The repository is on the blocklist.",
  digest: "This version is on the blocklist.",
}
const UNREADABLE = "It couldn't be read. It will be tried again."

/** A few stars more or less aren't news: otherwise every hour would change the index. */
const starsNow = (before: number | null, now: number) =>
  before !== null && Math.abs(now - before) < Math.max(1, before / 20) ? before : now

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
  /** What is listed of it now. */
  previous: ReadonlyArray<Listed>,
) {
  const github = yield* GitHub
  const scan = yield* (yield* Scanner).open
  const name = repository.full_name
  const now = yield* Clock.currentTimeMillis
  const pushedAt = Date.parse(repository.pushed_at ?? "")
  const rejected: Array<RejectedTemplate> = []
  let incomplete = false
  const reject = (path: string | null, reason: string, all: ReadonlyArray<TemplateFinding> = []) => {
    const findings = all.slice(0, MAX_FINDINGS)
    rejected.push({ repository: name, repositoryId: repository.id, path, commit, reason, findings })
  }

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
      if (findSecrets(path).length > 0) return reject(null, "The path of a template looks like a secret.")
      if (entries.find((entry) => entry.path === joinPath(path, "nawah-bot.json"))?.link === true)
        return reject(path, "Its nawah-bot.json is a link.")
      const checked = yield* readTemplate({
        scan,
        list: (manifest) => listFolder(path, manifest),
        read: (file, maxBytes) => github.file(name, commit, joinPath(path, file), maxBytes),
      })
      if (checked.package === null) return reject(path, "It has errors.", checked.findings)
      const before = previous.find(({ entry }) => entry.path === path && entry.digest === checked.digest)?.entry
      const entry = indexEntry({
        ...checked,
        repository: name,
        repositoryId: repository.id,
        ownerId: repository.owner.id,
        path,
        commit,
        stars: repository.stargazers_count,
        updatedAt: before?.updatedAt ?? (Number.isNaN(pushedAt) ? now : pushedAt),
        source: "community",
      })
      // An address too long for the index, for one.
      if (!Schema.is(TemplateIndexEntrySchema)(entry)) return reject(null, "The path of a template is too long.")
      return { entry, package: checked.package }
    }).pipe(
      // What goes wrong with one template is no reason to lose the others.
      Effect.catchTag("ScanError", (error) => Effect.sync(() => reject(path, error.message))),
      Effect.catchTag("GitHubError", (error) => {
        if (error.reason === "rate-limited") return Effect.fail(error)
        if (error.reason === "too-large") return Effect.sync(() => reject(path, "One of its files is too large."))
        if (error.reason === "over-budget")
          return Effect.sync(() => reject(path, "Reading the repository needs too many requests."))
        return Effect.sync(() => {
          incomplete = true
          const last = previous.find(({ entry }) => entry.path === path)
          if (last === undefined) reject(path, UNREADABLE)
          return last
        })
      }),
    ),
  )
  return { templates: templates.flatMap((template) => template ?? []), rejected, commit, incomplete }
}, Effect.scoped)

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
 * What can't be read this time keeps its last good entry; only a clear answer that it is gone takes it out. Whoever
 * waited longest is read first, so nothing is left out for good when a run ends before everything was read.
 */
export const updateGallery = Effect.fn("updateGallery")(function* (options: {
  readonly previous: Gallery
  /** Nawah's own and catalogue templates. */
  readonly seeds: ReadonlyArray<Listed>
  readonly blocklist: TemplateBlocklist
  /** This repository: its templates are seeds already. */
  readonly ownRepository: string
}) {
  const github = yield* GitHub
  const { previous, blocklist } = options
  const now = yield* Clock.currentTimeMillis
  const deadline = now + Duration.toMillis(TIME_BUDGET)
  let rateLimited = false

  const listedOf = (id: number): ReadonlyArray<Listed> =>
    previous.templates.flatMap((entry) => {
      const pkg = previous.packages.get(entry.digest)
      return entry.repositoryId !== id || pkg === undefined ? [] : [{ entry, package: pkg }]
    })
  const keep = (state: RepositoryState): Result => ({
    templates: listedOf(state.id),
    rejected: previous.rejected.filter((entry) => entry.repositoryId === state.id),
    state,
  })
  const isBlocked = (repository: string, repositoryId: number, ownerId: number) =>
    templateBlock(blocklist, { repository, repositoryId, ownerId }) !== null

  /** Reads a repository. When that fails it keeps what it had, and waits longer before the next try. */
  const readAgain = (repository: Repository, before: RepositoryState | undefined) => {
    const state: RepositoryState = {
      id: repository.id,
      ownerId: repository.owner.id,
      repository: repository.full_name,
      pushedAt: repository.pushed_at,
      defaultBranch: repository.default_branch,
      commit: before?.commit ?? null,
      readAt: now,
      failures: 0,
      nextAt: null,
      lookedUpAt: null,
    }
    const failures = (before?.failures ?? 0) + 1
    const failed = { ...state, failures, nextAt: now + backoff(failures) }
    const note = (commit: string | null, reason: string): RejectedTemplate => ({
      repository: repository.full_name,
      repositoryId: repository.id,
      path: null,
      commit,
      reason,
      findings: [],
    })
    return Effect.gen(function* () {
      const commit = yield* github.head(repository.full_name)
      // A push to another branch.
      const same = before?.repository === repository.full_name && before.commit === commit && before.nextAt === null
      if (same) return { ...keep(before), state: { ...state, readAt: before.readAt } }
      const { incomplete, ...read } = yield* readRepository(repository, commit, listedOf(repository.id))
      return { ...read, state: { ...(incomplete ? failed : state), commit } }
    }).pipe(
      Effect.provideService(RequestBudget, requestBudget()),
      Effect.timeoutOrElse({
        duration: REPOSITORY_TIMEOUT,
        orElse: () => Effect.fail(new GitHubError({ reason: "unavailable", message: "It took too long" })),
      }),
      Effect.catchCause((cause): Effect.Effect<Result> => {
        const error = cause.reasons.find(Cause.isFailReason)?.error
        const last = before === undefined ? nothing : keep(before)
        if (error?.reason === "rate-limited") {
          rateLimited = true
          return Effect.succeed(last)
        }
        if (error?.reason === "empty")
          return Effect.succeed({ templates: [], rejected: [note(null, "It has no commits yet.")], state })
        const rejected = [...last.rejected.filter(({ reason }) => reason !== UNREADABLE), note(null, UNREADABLE)]
        // Not the cause itself: it may quote the repository's files.
        return Effect.logWarning(`${repository.full_name}: ${error?.message ?? "unexpected error"}`).pipe(
          Effect.as({ ...last, rejected, state: failed }),
        )
      }),
    )
  }

  /** The search can miss a repository that is still there, so it is asked for by name. */
  const lookUp = (state: RepositoryState) =>
    github.repository(state.repository).pipe(
      Effect.map((repository) => {
        const listed = repository.id === state.id && !repository.private && repository.topics.includes(TOPIC)
        return listed ? keep({ ...state, lookedUpAt: now }) : nothing
      }),
      Effect.catch((error) => {
        if (error.reason === "rate-limited") rateLimited = true
        return Effect.succeed(error.reason === "gone" ? nothing : keep(state))
      }),
    )

  const search = yield* github.search(TOPIC)
  const states = new Map(previous.repositories.map((state) => [state.id, state]))
  const found = search.repositories.filter(
    (repository) =>
      !repository.private &&
      repository.disabled !== true &&
      repository.full_name.toLowerCase() !== options.ownRepository.toLowerCase() &&
      !isBlocked(repository.full_name, repository.id, repository.owner.id),
  )
  const seen = new Set(search.repositories.map((repository) => repository.id))
  const missing = previous.repositories.filter(
    (state) => !seen.has(state.id) && !isBlocked(state.repository, state.id, state.ownerId),
  )

  const kept: Array<Result> = []
  const work: Array<{
    readonly before: RepositoryState | undefined
    readonly ownerId: number
    readonly run: Effect.Effect<Result, never, GitHub | Scanner>
  }> = []
  for (const repository of found) {
    const before = states.get(repository.id)
    const unchanged =
      before?.repository === repository.full_name &&
      before.pushedAt === repository.pushed_at &&
      before.defaultBranch === repository.default_branch
    if (unchanged && (before.nextAt === null || now < before.nextAt)) kept.push(keep(before))
    else work.push({ before, ownerId: repository.owner.id, run: readAgain(repository, before) })
  }
  for (const state of missing) {
    const due = search.complete && (state.lookedUpAt === null || now - state.lookedUpAt >= DAY)
    if (due) work.push({ before: state, ownerId: state.ownerId, run: lookUp(state) })
    else kept.push(keep(state))
  }
  const ofOwner = new Map<number, number>()
  const done = yield* Effect.forEach(
    work.sort((a, b) => (a.before?.readAt ?? -1) - (b.before?.readAt ?? -1)),
    ({ before, ownerId, run }) =>
      Effect.gen(function* () {
        const count = (ofOwner.get(ownerId) ?? 0) + 1
        ofOwner.set(ownerId, count)
        const late = (yield* Clock.currentTimeMillis) > deadline
        if (!rateLimited && !late && count <= MAX_READ_PER_OWNER) return yield* run
        return before === undefined ? nothing : keep(before)
      }),
    { concurrency: 4 },
  )

  // Everything gone at once is more likely GitHub's trouble than the truth.
  const suspicious = found.length === 0 && missing.length > 1 && [...kept, ...done].every((r) => r.state === null)
  if (suspicious) yield* Effect.logWarning("Every repository seems gone at once; kept them all")
  const results = suspicious ? missing.map(keep) : [...kept, ...done]

  const stars = new Map(found.map((repository) => [repository.id, repository.stargazers_count]))
  const community = results
    .flatMap((result) => result.templates)
    .map((listed) => {
      const { stars: before, repositoryId } = listed.entry
      const current = repositoryId === null ? undefined : stars.get(repositoryId)
      if (current === undefined) return listed
      return { ...listed, entry: { ...listed.entry, stars: starsNow(before, current) } }
    })
  const rejected = results.flatMap((result) => result.rejected)
  /** Repositories of which something is left out though it is fine: read again later, in case it may be listed then. */
  const leftOut = new Set<number | null>()
  const leaveOut = ({ repository, repositoryId, path, commit }: TemplateIndexEntry, reason: string) => {
    rejected.push({ repository, repositoryId, path, commit, reason, findings: [] })
    leftOut.add(repositoryId)
  }
  const allowed = ({ entry }: Listed) => {
    const block = templateBlock(blocklist, entry)
    if (block !== null) leaveOut(entry, BLOCKED[block])
    return block === null
  }
  const fine = community.filter(allowed)
  const room = withinCaps(fine)
  for (const listed of fine) if (!room.has(listed)) leaveOut(listed.entry, "There is no room for it in the gallery.")
  const listed = [...options.seeds.filter(allowed), ...room]

  const order = { nawah: 0, catalogue: 1, community: 2 }
  const key = (entry: { repository: string; path: string | null }) => `${entry.repository} ${entry.path ?? ""}`
  const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return {
    templates: listed
      .map(({ entry }) => entry)
      .sort((a, b) => order[a.source] - order[b.source] || byKey(key(a), key(b))),
    rejected: capRejected(rejected.sort((a, b) => byKey(key(a), key(b)) || byKey(a.reason, b.reason))),
    repositories: results
      .flatMap(({ state }) => state ?? [])
      .map((state) => (leftOut.has(state.id) && state.nextAt === null ? { ...state, nextAt: now + WEEK } : state))
      .sort((a, b) => a.id - b.id),
    packages: new Map(listed.map(({ entry, package: pkg }) => [entry.digest, pkg])),
  } satisfies Gallery
})
