import { Effect, Layer, Option, Redacted } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { GitHub } from "./GitHub.ts"
import { directScan, Scanner } from "./Scanner.ts"

/** A file's text or bytes, a symbolic link, or one the tree says is this large. */
export type FakeFile =
  | string
  | Uint8Array
  | { readonly link: string }
  | { readonly size: number; readonly text: string }

export interface FakeRepository {
  readonly id: number
  readonly name: string
  /** By default a number of its own for each owner's name. */
  readonly ownerId?: number
  /** No commit yet: GitHub answers 409. */
  readonly empty?: boolean
  readonly files: Record<string, FakeFile>
  readonly commit?: string
  readonly pushedAt?: string
  readonly stars?: number
  readonly topics?: ReadonlyArray<string>
  readonly parent?: string
  /** GitHub cuts the recursive list of the root after this many files. */
  readonly truncateAt?: number
  /** Left out of search results, as when the search index lags behind. */
  readonly unlisted?: boolean
}

export const commitOf = (repository: FakeRepository) =>
  repository.commit ?? repository.id.toString(16).padStart(40, "0")

const describe = (r: FakeRepository) => ({
  id: r.id,
  full_name: r.name,
  owner: { id: r.ownerId ?? Number.parseInt(Buffer.from(r.name.split("/")[0]!).toString("hex").slice(0, 12), 16) },
  private: false,
  fork: r.parent !== undefined,
  default_branch: "main",
  pushed_at: r.pushedAt ?? "2026-12-01T00:00:00Z",
  stargazers_count: r.stars ?? 0,
  topics: r.topics ?? ["nawah-bot"],
})

const json = (body: unknown, init?: ResponseInit) => Response.json(body, init)

/** Answers as api.github.com and raw.githubusercontent.com do, from repositories a test can change between runs. */
export const fakeGitHub = (repositories: Array<FakeRepository>) => {
  const requests: Array<string> = []
  const headers: Array<Record<string, string | undefined>> = []
  /** Answers a request before the repositories do. */
  let intercept: (url: URL) => Response | undefined = () => undefined

  const answer = (url: URL): Response => {
    const special = intercept(url)
    if (special !== undefined) return special
    const parts = url.pathname.slice(1).split("/")
    if (url.host === "raw.githubusercontent.com") {
      const repository = repositories.find((r) => r.name === `${parts[0]}/${parts[1]}` && commitOf(r) === parts[2])
      const file = repository?.files[parts.slice(3).map(decodeURIComponent).join("/")]
      if (file === undefined) return new Response("404: Not Found", { status: 404 })
      if (typeof file === "string" || file instanceof Uint8Array) return new Response(file as BodyInit)
      return new Response("text" in file ? file.text : file.link)
    }
    if (url.pathname === "/search/repositories") {
      const items = repositories.filter((r) => r.unlisted !== true && (r.topics ?? ["nawah-bot"]).includes("nawah-bot"))
      const page = Number(url.searchParams.get("page"))
      return json({
        total_count: items.length,
        incomplete_results: false,
        items: items.slice((page - 1) * 100, page * 100).map(describe),
      })
    }
    const repository = repositories.find((r) => r.name === `${parts[1]}/${parts[2]}`)
    if (parts[0] !== "repos" || repository === undefined) return json({ message: "Not Found" }, { status: 404 })
    if (parts.length === 3)
      return json({
        ...describe(repository),
        ...(repository.parent === undefined ? {} : { parent: { full_name: repository.parent } }),
      })
    if (repository.empty === true) return json({ message: "Git Repository is empty." }, { status: 409 })
    if (parts[3] === "commits") return new Response(commitOf(repository))
    const [commit, folder = ""] = decodeURIComponent(parts[5]!).split(":")
    if (commit !== commitOf(repository)) return json({ message: "Not Found" }, { status: 404 })
    const recursive = url.searchParams.has("recursive")
    const prefix = folder === "" ? "" : `${folder}/`
    const tree = Object.entries(repository.files).flatMap(([path, file]) => {
      if (!path.startsWith(prefix)) return []
      const relative = path.slice(prefix.length)
      if (!recursive && relative.includes("/")) return []
      const link = typeof file === "object" && "link" in file
      const size = typeof file === "object" && "size" in file ? file.size : Buffer.byteLength(link ? file.link : file)
      return [{ path: relative, mode: link ? "120000" : "100644", type: "blob", size, sha: "0" }]
    })
    const cut = folder === "" && recursive ? repository.truncateAt : undefined
    return json({ sha: commit, tree: tree.slice(0, cut), truncated: cut !== undefined })
  }

  const http = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.sync(() => {
        requests.push(url.href)
        headers.push({ host: url.host, authorization: request.headers["authorization"] })
        return HttpClientResponse.fromWeb(request, answer(url))
      }),
    ),
  )
  return {
    repositories,
    requests,
    headers,
    intercept: (next: typeof intercept) => {
      intercept = next
    },
    /** Scans in this thread: a test's clock doesn't wait for another one. */
    layer: Layer.merge(
      GitHub.layer(Option.some(Redacted.make("the-token"))).pipe(Layer.provide(http)),
      Layer.succeed(Scanner, { open: Effect.succeed(directScan) }),
    ),
  }
}

/** The files of a valid template in a folder. */
export const templateIn = (
  folder: string,
  manifest: Record<string, unknown> = {},
  files: Record<string, FakeFile> = {},
) => {
  const all: Record<string, FakeFile> = {
    "nawah-bot.json": JSON.stringify({
      schema: 1,
      name: "Bug triager",
      description: "Sorts new issues",
      category: "engineering",
      license: "MIT",
      instructions: "INSTRUCTIONS.md",
      skills: ["skills/triage"],
      ...manifest,
    }),
    "INSTRUCTIONS.md": "Label each new issue.\n",
    "skills/triage/SKILL.md": "---\nname: triage\ndescription: Sort new issues\n---\n",
    ...files,
  }
  return Object.fromEntries(
    Object.entries(all).map(([path, file]) => [folder === "" ? path : `${folder}/${path}`, file]),
  )
}
