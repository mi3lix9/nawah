import { GithubRepository } from "@nawah/contracts"
import { Schema } from "effect"

export interface GithubLink {
  readonly repository: string
  /**
   * What follows `/tree/` or `/blob/`: a branch and a folder. Only GitHub knows where a branch's name ends, since it may
   * have a `/` in it. null: the link has none.
   */
  readonly tree: string | null
}

const isRepository = Schema.is(GithubRepository)

const decode = (path: string): string | null => {
  try {
    return decodeURIComponent(path)
  } catch {
    return null
  }
}

/** Reads `owner/repo` or a github.com URL of a repository, a folder in it, or its nawah-bot.json. null: neither. */
export const parseGithubLink = (link: string): GithubLink | null => {
  const text = link.trim()
  const short = text.replace(/\/+$/, "")
  if (isRepository(short)) return { repository: short.replace(/\.git$/, ""), tree: null }
  const url = URL.parse(/^(?:www\.)?github\.com\//i.test(text) ? `https://${text}` : text)
  if (url === null || url.protocol !== "https:" || !/^(?:www\.)?github\.com$/.test(url.host) || url.username !== "")
    return null
  const [owner = "", name = "", kind, ...rest] = url.pathname.split("/").slice(1)
  const repository = `${owner}/${name.replace(/\.git$/, "")}`
  if (!isRepository(repository)) return null
  const tree = rest.join("/").replace(/\/+$/, "")
  if (kind === undefined || kind === "") return { repository, tree: null }
  if ((kind !== "tree" && kind !== "blob") || tree === "") return null
  const path = decode(tree)
  if (path === null) return null
  return { repository, tree: kind === "blob" ? path.replace(/\/?nawah-bot\.json$/, "") : path }
}

/** The page of a folder ("" for the root) on GitHub, at a branch or a commit. */
export const githubFolderLink = (repository: string, ref: string, path: string): string =>
  [`https://github.com/${repository}/tree`, ...ref.split("/"), ...path.split("/").filter((part) => part !== "")]
    .map((part, i) => (i === 0 ? part : encodeURIComponent(part)))
    .join("/")
