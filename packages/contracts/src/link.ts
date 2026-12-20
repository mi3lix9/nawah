import { Schema } from "effect"
import { Media } from "./content.ts"

/**
 * Link previews (WhatsApp and Telegram style). The server fetches the page's Open Graph tags (the same no-private-address
 * rules as remote images) and keeps them a day; viewers never contact the site. A message previews at most one link.
 */

export const MAX_LINK_URL = 2000
export const LinkUrl = Schema.String.check(Schema.isPattern(/^https:\/\/\S+$/), Schema.isMaxLength(MAX_LINK_URL))
export type LinkUrl = typeof LinkUrl.Type

export const LinkPreview = Schema.Struct({
  /** The link as written in the message. */
  url: LinkUrl,
  /** og:site_name, else the host ("github.com"). */
  siteName: Schema.String,
  title: Schema.NullOr(Schema.String),
  description: Schema.NullOr(Schema.String),
  /** og:image, fetched and kept by the server like any remote image. */
  image: Schema.NullOr(Media),
})
export type LinkPreview = typeof LinkPreview.Type

/** What `messages.send` previews: absent picks the body's first link (Bots, older clients); null previews nothing. */
export const LinkChoice = Schema.NullOr(Schema.Struct({ url: LinkUrl }))
export type LinkChoice = typeof LinkChoice.Type

const LINK = /https:\/\/[^\s<>"'`]+/g
/** Closing punctuation that ends a sentence, not the link ("see https://x.com/a."). */
const TRAILING = /[.,;:!?…)\]}*_~]+$/

/** The https links of a body, in order, without trailing punctuation. Code spans are skipped. */
export const findLinks = (body: string): Array<string> => {
  const prose = body.replace(/```[\s\S]*?```|`[^`\n]*`/g, (m) => " ".repeat(m.length))
  const out: Array<string> = []
  for (const m of prose.matchAll(LINK)) {
    let url = m[0]
    // A Markdown link `[text](https://…)` ends at its ")": keep balanced parentheses only.
    while (TRAILING.test(url)) {
      const last = url[url.length - 1]!
      if (last === ")" && (url.match(/\(/g)?.length ?? 0) >= (url.match(/\)/g)?.length ?? 0)) break
      url = url.slice(0, -1)
    }
    if (url.length > "https://".length && url.length <= MAX_LINK_URL && !out.includes(url)) out.push(url)
  }
  return out
}

/** The link a message previews when nobody chose one. */
export const firstLink = (body: string): string | null => findLinks(body)[0] ?? null

/**
 * What `GET /api/og?path=` answers for a Nawah web path, so a link shared outside Nawah (WhatsApp, Telegram, Slack,
 * X) unfurls. Only what anyone holding the link may already see: a public channel, or the channel or Group an invite
 * code opens. Every other path answers 404 and shows Nawah's generic card.
 */
export const PageMeta = Schema.Struct({
  title: Schema.String,
  description: Schema.String,
  /** An absolute URL of the photo on the Nawah server, or null for none. */
  image: Schema.NullOr(Schema.String),
})
export type PageMeta = typeof PageMeta.Type
