// The remote images and library files of a Bot's page. The page can't load them (HTML_CSP) and must not: the server fetched them when the
// page was posted, and here the app (never the page) downloads them with its own media ticket and writes them into the
// source as `data:` URIs. The ticket, or a URL with it, never goes into the page: its scripts could read it.
import { findPageFiles, findPageImages, type Media, type MediaId, type Message } from "@nawah/contracts"

/** How long the app waits for a new page's images to reach the server before it shows the page without them. */
export const PAGE_IMAGES_WAIT_MS = 20_000
const DOWNLOAD_TIMEOUT_MS = 10_000
/**
 * A page's source with its images in, in characters. A URL used many times is written in as many times, and an Android
 * WebView takes at most 20 MB (after its own base64), so images past this stay out.
 */
export const MAX_PAGE_CHARS = 10_000_000
/** Finished pages kept, in characters: scrolling back to one, or opening it full screen, downloads nothing. */
const MAX_KEPT_CHARS = 20_000_000

/** A library file the server keeps (`fetchPageFile`): downloaded as bytes of no type, so the type is the one it has there. */
const FILE_TYPES: ReadonlySet<string> = new Set(["text/javascript", "text/css"])

const TYPES: ReadonlySet<string> = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"])

const base64 = (bytes: Uint8Array) => {
  let s = ""
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/**
 * What is at `url` as a `data:` URI; null when it can't be had in time or isn't a jpeg, png, webp or gif. `file`: the
 * type of a library file, taken as it is.
 */
export const imageDataUri = async (
  url: string,
  timeoutMs = DOWNLOAD_TIMEOUT_MS,
  file: string | null = null,
): Promise<string | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs)
  })
  const download = async () => {
    const res = await fetch(url)
    const type = file ?? (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase()
    if (!res.ok || (file === null && !TYPES.has(type))) return null
    if (file !== null) return `data:${type};charset=utf-8;base64,${base64(new Uint8Array(await res.arrayBuffer()))}`
    return `data:${type};base64,${base64(new Uint8Array(await res.arrayBuffer()))}`
  }
  try {
    return await Promise.race([download(), late])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * `source` with every image and library file that has a `data:` URI replaced by it, where `findPageImages` and
 * `findPageFiles` find it and nowhere else.
 */
export const withPageImages = (source: string, uris: ReadonlyMap<string, string>): string => {
  const out: Array<string> = []
  let at = 0
  let size = source.length
  const named = [...findPageImages(source), ...findPageFiles(source)].sort((a, b) => a.start - b.start)
  for (const { start, end, url } of named) {
    const uri = uris.get(url)
    if (uri === undefined || size + uri.length > MAX_PAGE_CHARS) continue
    size += uri.length
    out.push(source.slice(at, start), uri)
    at = end
  }
  out.push(source.slice(at))
  return out.join("")
}

/**
 * The page names scripts or styles of other sites that aren't in it: one the server doesn't fetch or couldn't, or a page
 * from before it did. The page shows without them, and the app says so.
 */
export const pagePartsMissing = (m: Pick<Message, "body" | "pageImages">): boolean => {
  if (m.pageImages === null) return false
  const have = new Set(m.pageImages.map((i) => i.url))
  return findPageFiles(m.body).some((f) => !have.has(f.url))
}

const fileType = (media: Media) => (FILE_TYPES.has(media.contentType) ? media.contentType : null)

type Page = Pick<Message, "id" | "body" | "pageImages">

/** Oldest first. `done` is set once the page is built. */
const pages = new Map<string, { readonly building: Promise<string>; done: string | null }>()
const keyOf = (m: Page) => `${m.id}:${(m.pageImages ?? []).map((i) => i.media.id).join()}`

const prune = () => {
  let total = 0
  for (const [key, p] of [...pages].reverse()) {
    total += p.done?.length ?? 0
    // The newest stays however big it is.
    if (total > MAX_KEPT_CHARS && p.done !== null && total > p.done.length) pages.delete(key)
  }
}

/** The page's source when it can be shown at once (it has no images, or they are in already), else null. */
export const readyPage = (m: Page): string | null =>
  m.pageImages === null ? null : m.pageImages.length === 0 ? m.body : (pages.get(keyOf(m))?.done ?? null)

/**
 * The page's source with its images in. Never fails: an image that can't be had stays as the Bot wrote it. Callers of
 * the same page share one download, and a page that got all its images is kept.
 */
export const buildPage = (m: Page, mediaUrl: (id: MediaId) => Promise<string>): Promise<string> => {
  const images = m.pageImages ?? []
  if (images.length === 0) return Promise.resolve(m.body)
  const key = keyOf(m)
  const known = pages.get(key)
  if (known) return known.building
  const uris = new Map<string, string>()
  const building = Promise.all(
    images.map(async ({ url, media }) => {
      const uri = await mediaUrl(media.id).then(
        (u) => imageDataUri(u, DOWNLOAD_TIMEOUT_MS, fileType(media)),
        () => null,
      )
      if (uri !== null) uris.set(url, uri)
    }),
  ).then(() => {
    const source = withPageImages(m.body, uris)
    if (uris.size === images.length) {
      entry.done = source
      prune()
    } else pages.delete(key)
    return source
  })
  const entry: { readonly building: Promise<string>; done: string | null } = { building, done: null }
  pages.set(key, entry)
  return building
}
