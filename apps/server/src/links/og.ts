/** What a page says about itself, from its <head>: Open Graph first, then Twitter cards, then plain HTML. */
export interface PageTags {
  readonly siteName: string
  readonly title: string | null
  readonly description: string | null
  /** An absolute https URL, or null. */
  readonly image: string | null
}

const MAX_TITLE = 200
const MAX_DESCRIPTION = 300

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }

const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return ENTITIES[e.toLowerCase()] ?? whole
  })

/** Whitespace folded, cut to `max` characters with an ellipsis; null when empty. */
const clean = (s: string | undefined, max: number): string | null => {
  const t = s === undefined ? "" : decodeEntities(s).replace(/\s+/g, " ").trim()
  if (t === "") return null
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t
}

const attrs = (tag: string): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const m of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g))
    out[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? ""
  return out
}

/** The charset a page's bytes are in: its Content-Type, else a <meta charset>, else UTF-8. */
export const charsetOf = (contentType: string | null, head: Uint8Array): string => {
  const fromHeader = contentType?.match(/charset=["']?([\w-]+)/i)?.[1]
  if (fromHeader) return fromHeader.toLowerCase()
  const ascii = new TextDecoder("latin1").decode(head.subarray(0, 4096))
  return ascii.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1]?.toLowerCase() ?? "utf-8"
}

/** The page's text in its own charset (UTF-8 when the name is unknown). */
export const decodePage = (bytes: Uint8Array, contentType: string | null): string => {
  try {
    return new TextDecoder(charsetOf(contentType, bytes)).decode(bytes)
  } catch {
    return new TextDecoder("utf-8").decode(bytes)
  }
}

/** The tags of `html` (the head is enough), with relative image URLs resolved against `pageUrl`. */
export const parsePageTags = (html: string, pageUrl: URL): PageTags => {
  const end = html.search(/<\/head\s*>|<body[\s>]/i)
  const head = (end >= 0 ? html.slice(0, end) : html).replace(/<!--[\s\S]*?-->/g, "")
  const meta = new Map<string, string>()
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0])
    const key = (a.property ?? a.name ?? a.itemprop)?.toLowerCase()
    if (key && a.content !== undefined && !meta.has(key)) meta.set(key, a.content)
  }
  const titleTag = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  const pick = (...keys: Array<string>) => keys.map((k) => meta.get(k)).find((v) => v !== undefined && v.trim() !== "")
  const rawImage = pick(
    "og:image:secure_url",
    "og:image",
    "og:image:url",
    "twitter:image",
    "twitter:image:src",
    "image",
  )
  let image: string | null = null
  if (rawImage) {
    try {
      const u = new URL(decodeEntities(rawImage.trim()), pageUrl)
      // An http image is tried over https: the proxy fetches nothing else.
      if (u.protocol === "http:") u.protocol = "https:"
      if (u.protocol === "https:") image = u.href
    } catch {
      image = null
    }
  }
  return {
    siteName: clean(pick("og:site_name", "application-name"), 80) ?? pageUrl.hostname.replace(/^www\./, ""),
    title: clean(pick("og:title", "twitter:title") ?? titleTag, MAX_TITLE),
    description: clean(pick("og:description", "twitter:description", "description"), MAX_DESCRIPTION),
    image,
  }
}
