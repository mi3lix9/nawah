import { Schema } from "effect"
import { Media } from "./content.ts"

/**
 * What a Bot's page ("bot-html") uses from other sites. The page itself may load nothing from one (HTML_CSP), so the server
 * fetches it when the page is posted and the app puts it in: the images, and the library files of `findPageFiles`.
 */

/**
 * Remote images in a Bot's page ("bot-html"). The page itself may never load one (HTML_CSP: an image URL is an outbound
 * channel), so the server fetches the ones written in its source when it is posted, and the app puts them in as `data:`
 * URIs. Both sides find them with `findPageImages`, so what the server fetched is what the app replaces.
 */

/** An image or a library file of a page the server fetched and keeps: `url` as `findPageImages` or `findPageFiles` answers it. */
export const PageImage = Schema.Struct({ url: Schema.String, media: Media })
export type PageImage = typeof PageImage.Type

const MAX_URL = 2000

export interface PageImageUrl {
  /** Where the URL is written in the source: [start, end). */
  readonly start: number
  readonly end: number
  /** The https URL to fetch: entities and JS escapes decoded, `//host` made https. */
  readonly url: string
}

const IMAGE_PATH = /\.(?:jpe?g|png|webp|gif)$/i
/** Never one of the image types the server keeps, whatever attribute or `url()` names it (fonts, mostly). */
const OTHER_PATH = /\.(?:css|m?js|json|woff2?|ttf|otf|eot|svg|mp4|webm|mov)$/i

const NAMED: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" }
const decodeEntities = (s: string) =>
  s.replace(/&(?:(amp|quot|apos|lt|gt)|#(\d{1,7})|#x([\da-f]{1,6}));/gi, (all, name, dec, hex) => {
    if (name) return NAMED[(name as string).toLowerCase()]!
    const code = dec ? Number(dec) : Number.parseInt(hex as string, 16)
    return code <= 0x10ffff ? String.fromCodePoint(code) : all
  })
/** A quote written as an entity, at an "&": in a style="…" it opens and closes `url(&quot;…&quot;)`. */
const ENTITY_QUOTE = /^&(?:quot|apos|#3[49]|#x2[27]);/i

/** A script or stylesheet a page names on another site. */
export interface PageFileUrl extends PageImageUrl {
  readonly kind: "script" | "style"
  /** The server fetches it: a file of a public package at an exact version, which never changes. */
  readonly allowed: boolean
}

const VERSION = String.raw`\d+\.\d+\.\d+(?:-[\w.-]+)?`
const LIBRARY_FILES = [
  new RegExp(
    String.raw`^https://(?:cdn\.jsdelivr\.net/npm|unpkg\.com)/(?:@[\w.-]+/)?[\w.-]+@${VERSION}(?:/[\w./@+-]*)?$`,
    "i",
  ),
  new RegExp(String.raw`^https://cdnjs\.cloudflare\.com/ajax/libs/[\w.-]+/\d[\w.-]*/[\w./@+-]+$`, "i"),
]
export const isLibraryFile = (url: string): boolean =>
  !url.includes("/../") && LIBRARY_FILES.some((pattern) => pattern.test(url))

/** The https scripts and stylesheets a page's `<script src>` and `<link rel=stylesheet href>` name, in order. */
export const findPageFiles = (source: string): Array<PageFileUrl> => scan(source).files

/**
 * The https image URLs written in a page's source, in order: `<img>` src and srcset (`<source>` too), a video's poster,
 * SVG `<image>`, CSS `url()`, and quoted URLs in scripts whose path ends like an image's. Links, scripts, stylesheets
 * and fonts are not images. The source is untrusted: one pass, every scan starts where the last one ended.
 */
export const findPageImages = (source: string): Array<PageImageUrl> => scan(source).images

const scan = (source: string) => {
  const found: Array<PageImageUrl> = []
  const files: Array<PageFileUrl> = []
  /** The `<link>` being read: its attributes come in any order. */
  let link: { rel: string; href: readonly [number, number] | null } = { rel: "", href: null }

  const add = (start: number, end: number, inScript = false) => {
    // An encoded URL is longer than what it stands for, but not without end.
    if (end - start > MAX_URL * 3) return
    let url = source.slice(start, end)
    if (inScript) url = url.replaceAll("\\/", "/").replaceAll("\\u0026", "&")
    url = decodeEntities(url)
    if (!inScript && url.startsWith("//")) url = `https:${url}`
    // Braces: a template (`${id}.jpg`, `{{cover}}`), not a URL yet.
    if (url.length > MAX_URL || !/^https:\/\/[^\s"'`<>\\{}]+$/i.test(url)) return
    const path = url.split(/[?#]/, 1)[0]!
    if (inScript ? IMAGE_PATH.test(path) : !OTHER_PATH.test(path)) found.push({ start, end, url })
  }

  const trimmed = (start: number, end: number) => {
    while (start < end && /\s/.test(source[start]!)) start++
    while (end > start && /\s/.test(source[end - 1]!)) end--
    add(start, end)
  }

  const file = (kind: PageFileUrl["kind"], start: number, end: number) => {
    while (start < end && /\s/.test(source[start]!)) start++
    while (end > start && /\s/.test(source[end - 1]!)) end--
    if (end - start > MAX_URL * 3) return
    let url = decodeEntities(source.slice(start, end))
    if (url.startsWith("//")) url = `https:${url}`
    if (url.length > MAX_URL || !/^https?:\/\/[^\s"'`<>\\{}]+$/i.test(url)) return
    files.push({ start, end, url, kind, allowed: isLibraryFile(url) })
  }

  /** The first index in [from, end) with one of `stops`, else `end`. */
  const until = (stops: string, from: number, end: number) => {
    while (from < end && !stops.includes(source[from]!)) from++
    return from
  }
  const SPACE = " \t\n\r\f"

  const srcset = (start: number, end: number) => {
    let i = start
    while (i < end) {
      while (i < end && (SPACE + ",").includes(source[i]!)) i++
      const from = i
      i = until(SPACE, i, end)
      let to = i
      while (to > from && source[to - 1] === ",") to--
      if (to > from) add(from, to)
      // No comma right after the URL: its descriptor ("2x", "640w") runs to the next one.
      if (to === i) i = until(",", i, end)
    }
  }

  const css = (start: number, end: number) => {
    const text = source.slice(start, end)
    const fn = /url\(/gi
    for (let m = fn.exec(text); m; m = fn.exec(text)) {
      let i = start + fn.lastIndex
      while (i < end && SPACE.includes(source[i]!)) i++
      const entity = ENTITY_QUOTE.exec(source.slice(i, i + 6))
      const quoted = source[i] === '"' || source[i] === "'" || entity !== null
      if (quoted) i += entity ? entity[0].length : 1
      const stops = `${SPACE}"'<>\\${quoted ? "" : ")"}${entity ? "&" : ""}`
      let to = until(stops, i, end)
      while (to < end && source[to] === "&" && !ENTITY_QUOTE.test(source.slice(to, to + 6)))
        to = until(stops, to + 1, end)
      fn.lastIndex = to - start
      if (!/@import\s*$/i.test(text.slice(Math.max(0, m.index - 12), m.index))) add(i, to)
    }
  }

  const script = (start: number, end: number) => {
    const text = source.slice(start, end)
    const open = /["'`(]https:(?=\/\/|\\\/)/gi
    for (let m = open.exec(text); m; m = open.exec(text)) {
      const from = start + m.index + 1
      const closer = m[0][0] === "(" ? ")" : m[0][0]!
      const stops = `${SPACE}"'\`<>\\${closer}`
      let to = from
      for (;;) {
        to = until(stops, to, end)
        if (source.startsWith("\\/", to)) to += 2
        else if (source.startsWith("\\u0026", to)) to += 6
        else break
      }
      to = Math.min(to, end)
      open.lastIndex = to - start
      // The same quote closes it, maybe escaped like the one that opened it (HTML in a JS string).
      if (source[to] === closer || (source[to] === "\\" && source[to + 1] === closer)) add(from, to, true)
    }
  }

  const attribute = (tag: string, name: string, start: number, end: number) => {
    if (tag === "script" && name === "src") file("script", start, end)
    else if (tag === "link") {
      if (name === "rel") link.rel = source.slice(start, end).toLowerCase()
      else if (name === "href") link.href ??= [start, end]
    } else if (name === "style") css(start, end)
    else if (name === "srcset" && (tag === "img" || tag === "source")) srcset(start, end)
    else if (
      (name === "src" && tag === "img") ||
      (name === "poster" && tag === "video") ||
      ((name === "href" || name === "xlink:href") && tag === "image")
    )
      trimmed(start, end)
  }

  /** Reads a tag's attributes from `i`; answers the index after its ">" (the source's end when it never closes). */
  const attributes = (tag: string, i: number): number => {
    const end = source.length
    for (;;) {
      while (i < end && (SPACE + "/").includes(source[i]!)) i++
      if (i >= end) return end
      if (source[i] === ">") return i + 1
      const nameAt = i
      i = until(`${SPACE}/>=`, i + 1, end)
      const name = source.slice(nameAt, i).toLowerCase()
      while (i < end && SPACE.includes(source[i]!)) i++
      if (source[i] !== "=") continue
      i++
      while (i < end && SPACE.includes(source[i]!)) i++
      const quote = source[i]
      if (quote === '"' || quote === "'") {
        const close = source.indexOf(quote, i + 1)
        if (close < 0) return end
        attribute(tag, name, i + 1, close)
        i = close + 1
      } else {
        const from = i
        i = until(`${SPACE}>`, i, end)
        attribute(tag, name, from, i)
      }
    }
  }

  let i = 0
  while ((i = source.indexOf("<", i)) >= 0) {
    if (source.startsWith("<!--", i)) {
      const end = source.indexOf("-->", i + 4)
      if (end < 0) break
      i = end + 3
      continue
    }
    if (!/[a-z]/i.test(source[++i] ?? "")) continue
    const nameAt = i
    i = until(`${SPACE}/>`, i, source.length)
    const tag = source.slice(nameAt, i).toLowerCase()
    link = { rel: "", href: null }
    i = attributes(tag, i)
    if (link.href !== null && link.rel.split(/\s+/).includes("stylesheet")) file("style", ...link.href)
    if (tag !== "script" && tag !== "style") continue
    const close = tag === "script" ? /<\/script/gi : /<\/style/gi
    close.lastIndex = i
    const end = close.exec(source)?.index ?? source.length
    if (tag === "script") script(i, end)
    else css(i, end)
    i = end
  }
  return { images: found, files }
}
