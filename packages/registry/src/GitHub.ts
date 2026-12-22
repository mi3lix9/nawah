import { GithubCommit, GithubRepository } from "@nawah/contracts"
import type { TemplateEntry } from "@nawah/templates"
import { Clock, Context, Duration, Effect, Layer, Option, Redacted, Schedule, Schema, Stream } from "effect"
import { HttpClient, HttpClientRequest, type HttpClientResponse } from "effect/http"

const API = "https://api.github.com"
const RAW = "https://raw.githubusercontent.com"

const REQUEST_TIMEOUT = Duration.seconds(30)
/** Longer than this, and the run goes on without what is missing: the next run is an hour away. */
const MAX_WAIT_SECONDS = 90
const MAX_JSON_BYTES = 16 * 1024 * 1024
/** GitHub answers at most this many results to one search. */
const SEARCH_CAP = 1000
const PAGE = 100

export class GitHubError extends Schema.TaggedError<GitHubError>()("GitHubError", {
  /**
   * `gone`: GitHub said it isn't there, or isn't public. `rate-limited`: nothing more to get in this run.
   * `over-budget`: more requests than this work may make. `empty`: the repository has no commit. `too-large`: more than
   * the caller allows. `refused`: asking again soon won't help. `unavailable`: it may work next time.
   */
  reason: Schema.Literals(["gone", "rate-limited", "over-budget", "empty", "too-large", "refused", "unavailable"]),
  message: Schema.String,
}) {}

/** The requests some work may still make to each host; it goes down as they are made. Null: no limit. */
export const RequestBudget = Context.Reference<{ api: number; files: number } | null>(
  "@nawah/registry/GitHub/RequestBudget",
  { defaultValue: () => null },
)

const Repository = Schema.Struct({
  id: Schema.Int,
  owner: Schema.Struct({ id: Schema.Int }),
  full_name: GithubRepository,
  private: Schema.Boolean,
  disabled: Schema.optionalKey(Schema.Boolean),
  fork: Schema.Boolean,
  default_branch: Schema.String,
  pushed_at: Schema.NullOr(Schema.String),
  stargazers_count: Schema.Int,
  topics: Schema.Array(Schema.String),
  parent: Schema.optionalKey(Schema.Struct({ full_name: GithubRepository })),
})
export type Repository = typeof Repository.Type

const SearchPage = Schema.Struct({
  total_count: Schema.Int,
  incomplete_results: Schema.Boolean,
  items: Schema.Array(Schema.Unknown),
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

export interface FoundRepositories {
  readonly repositories: ReadonlyArray<Repository>
  /** false: some repositories may be missing, so a missing one says nothing. */
  readonly complete: boolean
}

export interface Listing {
  readonly entries: ReadonlyArray<TemplateEntry>
  /** GitHub left files out because there are too many. */
  readonly truncated: boolean
}

/** Read-only access to GitHub's public data. It talks to GitHub's own two hosts and never follows a link to another. */
export class GitHub extends Context.Service<
  GitHub,
  {
    /** Every public repository with the topic, forks too. Never fails: what went wrong shows as not `complete`. */
    readonly search: (topic: string) => Effect.Effect<FoundRepositories>
    readonly repository: (repository: string) => Effect.Effect<Repository, GitHubError>
    /** The newest commit of the default branch. */
    readonly head: (repository: string) => Effect.Effect<string, GitHubError>
    /** The files of a folder ("" for the root) at a commit. */
    readonly list: (
      repository: string,
      commit: string,
      folder: string,
      options: { readonly recursive: boolean },
    ) => Effect.Effect<Listing, GitHubError>
    readonly file: (
      repository: string,
      commit: string,
      path: string,
      maxBytes: number,
    ) => Effect.Effect<Uint8Array, GitHubError>
  }
>()("@nawah/registry/GitHub") {
  /** The token only raises the rate limit; it is sent to the API's host alone. */
  static readonly layer = (token: Option.Option<Redacted.Redacted>) =>
    Layer.effect(
      GitHub,
      Effect.gen(function* () {
        const client = yield* HttpClient.HttpClient

        const unavailable = (message: string) => new GitHubError({ reason: "unavailable", message })

        const readBody = (response: HttpClientResponse.HttpClientResponse, maxBytes: number) =>
          Effect.gen(function* () {
            const chunks: Array<Uint8Array> = []
            let size = 0
            const tooLarge = new GitHubError({ reason: "too-large", message: `More than ${maxBytes} bytes` })
            if (Number(response.headers["content-length"] ?? 0) > maxBytes) return yield* tooLarge
            yield* response.stream.pipe(
              Stream.mapError(() => unavailable("The answer broke off")),
              Stream.runForEach((chunk) => {
                size += chunk.length
                if (size > maxBytes) return Effect.fail(tooLarge)
                chunks.push(chunk)
                return Effect.void
              }),
            )
            const bytes = new Uint8Array(size)
            let at = 0
            for (const chunk of chunks) {
              bytes.set(chunk, at)
              at += chunk.length
            }
            return bytes
          })

        /** Seconds until GitHub takes requests again, or null when it isn't about the rate. */
        const rateWait = (response: HttpClientResponse.HttpClientResponse) =>
          Effect.gen(function* () {
            if (response.status !== 403 && response.status !== 429) return null
            const retryAfter = Number(response.headers["retry-after"])
            if (retryAfter > 0) return retryAfter
            if (response.headers["x-ratelimit-remaining"] === "0") {
              const now = yield* Clock.currentTimeMillis
              return Math.max(1, Math.ceil(Number(response.headers["x-ratelimit-reset"]) - now / 1000) + 1)
            }
            return response.status === 429 ? 60 : null
          })

        // The quota is shared with everything else that uses the token, so a tenth of it is left alone.
        let reserveUntil = 0
        const noteQuota = ({ headers }: HttpClientResponse.HttpClientResponse) => {
          if (headers["x-ratelimit-resource"] !== "core") return
          const low = Number(headers["x-ratelimit-remaining"]) <= Number(headers["x-ratelimit-limit"]) / 10
          reserveUntil = low ? Number(headers["x-ratelimit-reset"]) * 1000 : 0
        }
        const allowed = Effect.fnUntraced(function* (url: URL) {
          const budget = yield* RequestBudget
          const host = url.origin === API ? "api" : "files"
          if (budget !== null && budget[host]-- <= 0)
            return yield* new GitHubError({ reason: "over-budget", message: "It needs too many requests" })
          const search = url.pathname.startsWith("/search/")
          if (host === "api" && !search && (yield* Clock.currentTimeMillis) < reserveUntil)
            return yield* new GitHubError({ reason: "rate-limited", message: "Most of GitHub's rate limit is used up" })
        })

        const get = (url: URL, accept: string, maxBytes: number, tries = 3): Effect.Effect<Uint8Array, GitHubError> =>
          Effect.gen(function* () {
            yield* allowed(url)
            const response = yield* client
              .execute(
                HttpClientRequest.get(url).pipe(
                  HttpClientRequest.setHeaders({
                    accept,
                    "user-agent": "template-registry",
                    ...(url.origin === API && Option.isSome(token)
                      ? { authorization: `Bearer ${Redacted.value(token.value)}` }
                      : {}),
                  }),
                ),
              )
              .pipe(Effect.mapError(() => unavailable("GitHub can't be reached")))
            const { status } = response
            noteQuota(response)
            if (status >= 200 && status < 300) return yield* readBody(response, maxBytes)
            if (status >= 300 && status < 400) {
              // A renamed repository answers with its new address on the same host.
              const next = URL.parse(response.headers["location"] ?? "", url)
              if (next === null || next.origin !== url.origin || tries <= 1)
                return yield* unavailable("GitHub answered with a link to somewhere else")
              return yield* get(next, accept, maxBytes, tries - 1)
            }
            if (status === 404 || status === 410 || status === 451)
              return yield* new GitHubError({ reason: "gone", message: `GitHub answered ${status}` })
            if (status === 409) return yield* new GitHubError({ reason: "empty", message: "It has no commits" })
            const wait = yield* rateWait(response)
            if (wait === null && status < 500)
              return yield* new GitHubError({ reason: "refused", message: `GitHub answered ${status}` })
            if (wait === null) return yield* unavailable(`GitHub answered ${status}`)
            if (!(wait <= MAX_WAIT_SECONDS) || tries <= 1)
              return yield* new GitHubError({ reason: "rate-limited", message: "GitHub's rate limit is used up" })
            yield* Effect.sleep(Duration.seconds(wait))
            return yield* get(url, accept, maxBytes, tries - 1)
          })

        const fetchBytes = (url: URL, accept: string, maxBytes: number) =>
          get(url, accept, maxBytes).pipe(
            // Waiting for the rate limit happens inside, at most twice.
            Effect.timeoutOrElse({
              duration: Duration.sum(REQUEST_TIMEOUT, Duration.seconds(2 * MAX_WAIT_SECONDS)),
              orElse: () => Effect.fail(unavailable("GitHub took too long")),
            }),
            Effect.retry({
              while: (e) => e.reason === "unavailable",
              schedule: Schedule.exponential(Duration.seconds(1)),
              times: 2,
            }),
          )

        const fetchJson = <S extends Schema.ConstraintDecoder<unknown>>(url: URL, schema: S) =>
          fetchBytes(url, "application/vnd.github+json", MAX_JSON_BYTES).pipe(
            Effect.flatMap((bytes) =>
              Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(new TextDecoder().decode(bytes)).pipe(
                Effect.mapError(() => unavailable("GitHub answered something unexpected")),
              ),
            ),
          )

        const segments = (path: string) => path.split("/").map(encodeURIComponent).join("/")

        const search = Effect.fn("GitHub.search")(function* (topic: string) {
          const found = new Map<number, Repository>()
          let complete = true
          const page = (range: string, number: number) => {
            const url = new URL("/search/repositories", API)
            url.searchParams.set("q", `topic:${topic} fork:true${range}`)
            url.searchParams.set("per_page", String(PAGE))
            url.searchParams.set("page", String(number))
            return fetchJson(url, SearchPage).pipe(
              Effect.tap((answer) =>
                Effect.sync(() => {
                  if (answer.incomplete_results) complete = false
                  for (const item of answer.items) {
                    const repository = Schema.decodeUnknownOption(Repository)(item)
                    if (Option.isSome(repository)) found.set(repository.value.id, repository.value)
                    else complete = false
                  }
                }),
              ),
            )
          }
          /** Splits the time repositories were created in until each half has few enough results to page through. */
          const between = (from: number, to: number, range: string): Effect.Effect<void, GitHubError> =>
            Effect.gen(function* () {
              const { total_count: total } = yield* page(range, 1)
              if (total > SEARCH_CAP && to - from > 1) {
                const middle = Math.floor((from + to) / 2)
                yield* between(from, middle, created(from, middle))
                return yield* between(middle + 1, to, created(middle + 1, to))
              }
              if (total > SEARCH_CAP) complete = false
              const pages = Math.ceil(Math.min(total, SEARCH_CAP) / PAGE)
              for (let number = 2; number <= pages; number++) yield* page(range, number)
            })
          const iso = (seconds: number) => new Date(seconds * 1000).toISOString().replace(".000Z", "Z")
          const created = (from: number, to: number) => ` created:${iso(from)}..${iso(to)}`

          const now = Math.ceil((yield* Clock.currentTimeMillis) / 1000)
          yield* between(Date.UTC(2008, 0, 1) / 1000, now, "").pipe(
            Effect.catch((error) =>
              Effect.logWarning(`The search didn't finish: ${error.message}`).pipe(
                Effect.andThen(Effect.sync(() => void (complete = false))),
              ),
            ),
          )
          return { repositories: [...found.values()], complete }
        })

        const repository = Effect.fn("GitHub.repository")((name: string) =>
          fetchJson(new URL(`/repos/${name}`, API), Repository),
        )

        const head = Effect.fn("GitHub.head")((name: string) =>
          fetchBytes(new URL(`/repos/${name}/commits/HEAD`, API), "application/vnd.github.sha", 1024).pipe(
            Effect.flatMap((bytes) =>
              Schema.decodeUnknownEffect(GithubCommit)(new TextDecoder().decode(bytes).trim()).pipe(
                Effect.mapError(() => unavailable("GitHub answered something unexpected")),
              ),
            ),
          ),
        )

        const list = Effect.fn("GitHub.list")(function* (
          name: string,
          commit: string,
          folder: string,
          options: { readonly recursive: boolean },
        ) {
          const treeish = folder === "" ? commit : encodeURIComponent(`${commit}:${folder}`)
          const url = new URL(`/repos/${name}/git/trees/${treeish}`, API)
          if (options.recursive) url.searchParams.set("recursive", "1")
          const { tree, truncated } = yield* fetchJson(url, Tree)
          const entries = tree.flatMap(({ path, mode, type, size }): ReadonlyArray<TemplateEntry> => {
            if (type === "tree") return []
            const link = type !== "blob" || mode === "120000"
            return [{ path: folder === "" ? path : `${folder}/${path}`, size: size ?? 0, link }]
          })
          return { entries, truncated }
        })

        const file = Effect.fn("GitHub.file")((name: string, commit: string, path: string, maxBytes: number) =>
          fetchBytes(new URL(`/${name}/${commit}/${segments(path)}`, RAW), "*/*", maxBytes),
        )

        return GitHub.of({ search, repository, head, list, file })
      }),
    )
}
