import {
  type BotTemplatePackage,
  templateBlock,
  type TemplateBlocklist,
  type TemplateIndexEntry,
} from "@nawah/contracts"
import { digestPackage, readPackage } from "@nawah/templates"
import { Effect, Layer } from "effect"
import { Remote, RemoteError } from "../src/media/Remote.ts"

/** A public repository, as a test may change it between requests. */
export interface FakeRepository {
  name: string
  id: number
  ownerId: number
  private?: boolean
  commit: string
  stars?: number
  /** `{ link }`: a symbolic link; `{ size }`: a file the list says is this large. */
  files: Record<string, string | Uint8Array | { readonly link: string } | { readonly size: number }>
}

export const REGISTRY = "https://registry.example/v1"
const encode = (text: string) => new TextEncoder().encode(text)

/** GitHub's two hosts and a public gallery, answering from memory. Every request is recorded with its headers. */
export const fakeInternet = () => {
  const state = {
    repositories: [] as Array<FakeRepository>,
    /** Files of the published gallery, by their path under `REGISTRY`; null: it can't be reached. */
    registry: {} as Record<string, string> | null,
    /** Answers before anything else does. */
    intercept: (_url: URL) =>
      undefined as { status: number; body?: string; location?: string; reset?: number } | undefined,
    requests: [] as Array<{ url: string; authorization: string | undefined }>,
  }
  const answer = (url: URL): { status: number; body?: string | Uint8Array; location?: string; reset?: number } => {
    const special = state.intercept(url)
    if (special) return special
    if (url.href.startsWith(`${REGISTRY}/`)) {
      const body = state.registry?.[url.href.slice(REGISTRY.length + 1)]
      return body === undefined ? { status: 404 } : { status: 200, body }
    }
    const parts = url.pathname.slice(1).split("/")
    if (url.host === "raw.githubusercontent.com") {
      const repository = state.repositories.find((r) => r.name === `${parts[0]}/${parts[1]}` && r.commit === parts[2])
      const file = repository?.files[parts.slice(3).map(decodeURIComponent).join("/")]
      if (file === undefined) return { status: 404 }
      return { status: 200, body: typeof file === "string" || file instanceof Uint8Array ? file : "x" }
    }
    const byId = parts[0] === "repositories"
    const repository = state.repositories.find((r) =>
      byId ? String(r.id) === parts[1] : r.name.toLowerCase() === `${parts[1]}/${parts[2]}`.toLowerCase(),
    )
    if (!repository) return { status: 404 }
    const rest = parts.slice(byId ? 2 : 3)
    if (rest.length === 0)
      return {
        status: 200,
        body: JSON.stringify({
          id: repository.id,
          owner: { id: repository.ownerId },
          full_name: repository.name,
          private: repository.private ?? false,
          default_branch: "main",
          stargazers_count: repository.stars ?? 0,
        }),
      }
    if (rest[0] === "commits") return { status: 200, body: repository.commit }
    const [commit, folder = ""] = decodeURIComponent(rest[2]!).split(":")
    if (commit !== repository.commit) return { status: 404 }
    const prefix = folder === "" ? "" : `${folder}/`
    const tree = Object.entries(repository.files).flatMap(([path, file]) => {
      if (!path.startsWith(prefix)) return []
      const link = typeof file === "object" && "link" in file
      const size = typeof file === "object" && "size" in file ? file.size : link ? 1 : file.length
      return [{ path: path.slice(prefix.length), mode: link ? "120000" : "100644", type: "blob", size }]
    })
    return tree.length === 0 ? { status: 404 } : { status: 200, body: JSON.stringify({ tree, truncated: false }) }
  }
  const layer = Layer.succeed(
    Remote,
    Remote.of({
      resolve: (host) =>
        ["api.github.com", "raw.githubusercontent.com", "registry.example"].includes(host) &&
        (state.registry !== null || host !== "registry.example")
          ? Effect.succeed(["140.82.112.5"])
          : Effect.fail(new RemoteError({ reason: "the host does not resolve" })),
      get: ({ url, headers, maxBytes }) =>
        Effect.suspend(() => {
          state.requests.push({ url: url.href, authorization: headers?.["authorization"] })
          const { status, body = "", location = null, reset = null } = answer(url)
          const bytes = typeof body === "string" ? encode(body) : body
          if (bytes.length > maxBytes) return Effect.fail(new RemoteError({ reason: "the file is too big" }))
          return Effect.succeed({ status, location, contentType: null, body: bytes, rateLimitReset: reset })
        }),
    }),
  )
  return { state, layer }
}

/** The files of a small template, in a folder. */
export const templateFilesIn = (
  folder: string,
  manifest: Record<string, unknown> = {},
  files: FakeRepository["files"] = {},
): FakeRepository["files"] =>
  Object.fromEntries(
    Object.entries({
      "nawah-bot.json": JSON.stringify({
        schema: 1,
        name: "Bug triager",
        description: "Sorts new issues",
        category: "engineering",
        license: "MIT",
        soul: "SOUL.md",
        instructions: "INSTRUCTIONS.md",
        ...manifest,
      }),
      "SOUL.md": "You sort.\n",
      "INSTRUCTIONS.md": "Label each new issue.\n",
      ...files,
    }).map(([path, file]) => [folder === "" ? path : `${folder}/${path}`, file]),
  )

/** The package those files make. */
export const packageOf = (manifest: Record<string, unknown> = {}, files: Record<string, string> = {}) => {
  const all = Object.entries(templateFilesIn("", manifest, files)).map(([path, text]) => ({
    path,
    text: text as string,
  }))
  return readPackage(all).package!
}

/** What the gallery job publishes for some templates. */
export const published = (
  templates: ReadonlyArray<{ readonly package: BotTemplatePackage; readonly entry?: Partial<TemplateIndexEntry> }>,
  blocklist: TemplateBlocklist = { repositories: [], owners: [], digests: [] },
): Record<string, string> => {
  const entries = templates.map(({ package: pkg, entry }): TemplateIndexEntry => ({
    repository: "example/bots",
    repositoryId: 7,
    ownerId: 8,
    path: "triager",
    commit: "a".repeat(40),
    url: `https://github.com/example/bots/tree/${"a".repeat(40)}/triager`,
    digest: digestPackage(pkg),
    name: pkg.name,
    description: pkg.description,
    category: pkg.category,
    author: pkg.author,
    license: pkg.license ?? "MIT",
    stars: 3,
    updatedAt: 1000,
    warnings: [],
    source: "community",
    ...entry,
  }))
  return {
    "index.json": JSON.stringify({
      schema: 1,
      generatedAt: 1,
      blocklist,
      templates: entries.filter((entry) => templateBlock(blocklist, entry) === null),
    }),
    ...Object.fromEntries(
      templates.map((t) => [`packages/${digestPackage(t.package)}.json`, JSON.stringify(t.package)]),
    ),
  }
}
