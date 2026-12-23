import {
  GithubCommit,
  GithubRepository,
  Invalid,
  MAX_TEMPLATE_FILE_BYTES,
  MAX_TEMPLATE_PHOTO_BYTES,
  NotFound,
  RateLimited,
  TEMPLATE_MANIFEST_FILE,
  templatePathProblem,
} from "@nawah/contracts"
import {
  githubFolderLink,
  hasErrors,
  parseManifest,
  readPackage,
  type ReadTemplate,
  type TemplateEntry,
  templateFiles,
  templateFolders,
} from "@nawah/templates"
import { Effect, Redacted, Schema } from "effect"
import { requestRemote } from "../media/proxy.ts"
import { now } from "../util.ts"
import { TemplateSettings } from "./TemplateSettings.ts"

// Reads a template from a public GitHub repository, from GitHub's own two hosts only. What it reads is a stranger's
// text: it is checked and scanned, and nothing in it is run.

const API = "https://api.github.com"
const RAW = "https://raw.githubusercontent.com"
/** GitHub lists about 100 000 files at most; a repository with that many is asked for by its folder. */
const MAX_JSON_BYTES = 8 * 1024 * 1024
const MAX_CHOICES = 50
const MINUTE = 60_000
const COMMIT = /^[0-9a-f]{40}$/

const Repository = Schema.Struct({
  id: Schema.Int,
  owner: Schema.Struct({ id: Schema.Int }),
  full_name: GithubRepository,
  private: Schema.Boolean,
  default_branch: Schema.String,
  stargazers_count: Schema.Int,
})
const Tree = Schema.Struct({
  truncated: Schema.Boolean,
  tree: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      mode: Schema.String,
      type: Schema.String,
      size: Schema.optionalKey(Schema.Int),
    }),
  ),
})

export interface GithubFolder {
  readonly repository: string
  readonly repositoryId: number
  readonly ownerId: number
  readonly commit: string
  readonly path: string
  readonly stars: number
}
export type GithubAnswer =
  | (GithubFolder & { readonly _tag: "template"; readonly read: ReadTemplate })
  | { readonly _tag: "choices"; readonly choices: ReadonlyArray<{ readonly path: string; readonly link: string }> }

const unexpected = () => new Invalid({ message: "GitHub answered something unexpected. Try again later." })

const get = (url: string, accept: string, maxBytes: number, missing: NotFound) =>
  Effect.gen(function* () {
    const { githubToken } = yield* TemplateSettings
    const { status, bytes, rateLimitReset } = yield* requestRemote(url, {
      accept,
      maxBytes,
      sameOrigin: true,
      headers: {
        "user-agent": "template-reader",
        ...(githubToken !== null && url.startsWith(`${API}/`)
          ? { authorization: `Bearer ${Redacted.value(githubToken)}` }
          : {}),
      },
    })
    if (status === 200) return bytes
    if (status === 404 || status === 409 || status === 410 || status === 451) return yield* missing
    // GitHub counts by this server's address, or its token.
    if (status === 403 || status === 429) {
      const wait = rateLimitReset === null ? 0 : rateLimitReset * 1000 - (yield* now)
      return yield* new RateLimited({ retryAfterMs: Math.max(MINUTE, wait) })
    }
    return yield* unexpected()
  })

const getJson = <S extends Schema.ConstraintDecoder<unknown>>(url: string, schema: S, missing: NotFound) =>
  get(url, "application/vnd.github+json", MAX_JSON_BYTES, missing).pipe(
    Effect.flatMap((bytes) =>
      Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(new TextDecoder().decode(bytes)).pipe(
        Effect.mapError(unexpected),
      ),
    ),
  )

const join = (folder: string, path: string) => (folder === "" ? path : `${folder}/${path}`)

/**
 * The template in a repository, at the newest commit of its default branch. `tree` is what a link has after `/tree/`;
 * `path` a folder known already; with neither, the root. Without a template right there, the ones in folders below.
 *
 * Only the default branch: GitHub answers for the commits of every fork under the original's name, so a link with a
 * commit could show a stranger's template as someone else's.
 */
export const readGithub = Effect.fn("readGithub")(
  function* (
    from: { readonly repository: string } | { readonly repositoryId: number },
    where: { readonly tree: string | null } | { readonly path: string },
  ) {
    const asked = "repository" in from ? from.repository : String(from.repositoryId)
    const missing = new NotFound({ what: "public repository", id: asked })
    const repo = yield* getJson(
      "repository" in from ? `${API}/repos/${from.repository}` : `${API}/repositories/${from.repositoryId}`,
      Repository,
      missing,
    )
    // The server's token may see more than the person asking.
    if (repo.private) return yield* missing
    const { full_name: repository, default_branch: branch } = repo

    let path = "path" in where ? where.path : ""
    if ("tree" in where && where.tree !== null) {
      const { tree } = where
      if (tree !== branch && !tree.startsWith(`${branch}/`))
        return yield* new Invalid({
          message: COMMIT.test(tree.split("/", 1)[0]!)
            ? `This link is for one commit. Link to the folder on the default branch ("${branch}") instead.`
            : `Only the repository's default branch ("${branch}") can be used`,
        })
      path = tree.slice(branch.length + 1)
    }
    const problem = path === "" ? null : templatePathProblem(path)
    if (problem !== null) return yield* new Invalid({ message: `The folder's path ${problem}` })

    const head = yield* get(`${API}/repos/${repository}/commits/HEAD`, "application/vnd.github.sha", 1024, missing)
    const commit = yield* Schema.decodeUnknownEffect(GithubCommit)(new TextDecoder().decode(head).trim()).pipe(
      Effect.mapError(unexpected),
    )
    const noTemplate = new NotFound({ what: TEMPLATE_MANIFEST_FILE, id: join(repository, path) })
    const treeish = path === "" ? commit : encodeURIComponent(`${commit}:${path}`)
    const { tree, truncated } = yield* getJson(
      `${API}/repos/${repository}/git/trees/${treeish}?recursive=1`,
      Tree,
      noTemplate,
    )
    const entries = tree.flatMap((entry): ReadonlyArray<TemplateEntry> =>
      entry.type === "tree"
        ? []
        : [{ path: entry.path, size: entry.size ?? 0, link: entry.type !== "blob" || entry.mode === "120000" }],
    )
    const folders = templateFolders(entries)
    if (truncated && folders[0] !== "")
      return yield* new Invalid({
        message: "The repository is too large to look through. Link to the template's folder.",
      })
    if (folders.length === 0) return yield* noTemplate
    if (folders.length > 1 && folders[0] !== "")
      return {
        _tag: "choices",
        choices: folders
          .map((folder) => join(path, folder))
          .filter((folder) => templatePathProblem(folder) === null)
          .slice(0, MAX_CHOICES)
          .map((folder) => ({ path: folder, link: githubFolderLink(repository, branch, folder) })),
      } satisfies GithubAnswer
    const inner = folders[0]!
    const folder = join(path, inner).replace(/\/$/, "")
    const own = entries.flatMap((entry) =>
      inner === ""
        ? [entry]
        : entry.path.startsWith(`${inner}/`)
          ? [{ ...entry, path: entry.path.slice(inner.length + 1) }]
          : [],
    )
    return {
      _tag: "template",
      repository,
      repositoryId: repo.id,
      ownerId: repo.owner.id,
      commit,
      path: folder,
      stars: repo.stargazers_count,
      read: yield* readFolder(repository, commit, folder, own, truncated),
    } satisfies GithubAnswer
  },
  Effect.timeoutOrElse({
    duration: "40 seconds",
    orElse: () => Effect.fail(new Invalid({ message: "GitHub took too long. Try again later." })),
  }),
)

const readFolder = Effect.fnUntraced(function* (
  repository: string,
  commit: string,
  folder: string,
  entries: ReadonlyArray<TemplateEntry>,
  truncated: boolean,
) {
  const refuse = (findings: ReadTemplate["findings"]): ReadTemplate => ({ package: null, digest: null, findings })
  const read = (path: string, maxBytes: number) =>
    get(
      `${RAW}/${[repository, commit, ...join(folder, path).split("/").map(encodeURIComponent)].join("/")}`,
      "*/*",
      maxBytes,
      new NotFound({ what: "file", id: path }),
    ).pipe(Effect.map((bytes) => ({ path, bytes })))

  // A link or a file that is too large is refused from the list, before anything is downloaded.
  const listed = entries.find((entry) => entry.path === TEMPLATE_MANIFEST_FILE)
  if (listed?.link === true) return refuse(readPackage([{ path: TEMPLATE_MANIFEST_FILE, link: true }]).findings)
  const manifestFile = yield* read(TEMPLATE_MANIFEST_FILE, MAX_TEMPLATE_FILE_BYTES)
  const { manifest } = parseManifest(new TextDecoder().decode(manifestFile.bytes))
  if (manifest === null) return refuse(readPackage([manifestFile]).findings)
  const files = templateFiles(manifest, entries)
  if (hasErrors(files.findings)) return refuse(files.findings)
  // Part of the list is missing, so a skill could lose files without a word.
  if (truncated) return yield* new Invalid({ message: "The template's folder has too many files" })
  const all = yield* Effect.forEach(
    files.all,
    (path) => read(path, path === files.photo ? MAX_TEMPLATE_PHOTO_BYTES : MAX_TEMPLATE_FILE_BYTES),
    { concurrency: 6 },
  )
  const result = readPackage([manifestFile, ...all])
  return { ...result, findings: [...result.findings, ...files.findings] }
})
