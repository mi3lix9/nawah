// The card a Nawah link shows when it is shared outside Nawah (WhatsApp, Telegram, Slack, X): Open Graph and Twitter
// tags, written into the page's <head> by routes/_middleware.ts. Crawlers don't run the app, so the tags must be in
// the HTML the server sends.

export interface ShareCard {
  readonly title: string
  readonly description: string
  /** An absolute URL, or null for Nawah's icon. */
  readonly image: string | null
}

export const GENERIC_CARD: ShareCard = {
  title: "Nawah",
  description: "Chats, Groups and Bots that run on your own computer.",
  image: null,
}

/** Paths that may have a card of their own (the server's `GET /api/og` decides): channels and invite links. */
export const hasOwnCard = (pathname: string) => /^\/(ch|feed|cj|join)\/[^/]+\/?$/.test(pathname)

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

/** The tags for `card` at `pageUrl`; `origin` serves the fallback icon. */
export const cardTags = (card: ShareCard, pageUrl: string, origin: string): string => {
  const image = card.image ?? `${origin}/app-icon.png`
  const tags: Array<[string, string, string]> = [
    ["property", "og:type", "website"],
    ["property", "og:site_name", "Nawah"],
    ["property", "og:url", pageUrl],
    ["property", "og:title", card.title],
    ["property", "og:description", card.description],
    ["property", "og:image", image],
    ["name", "description", card.description],
    // A photo is square: the small card, as Telegram and WhatsApp show channels and Groups.
    ["name", "twitter:card", "summary"],
    ["name", "twitter:title", card.title],
    ["name", "twitter:description", card.description],
    ["name", "twitter:image", image],
  ]
  return tags.map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeHtml(value)}">`).join("")
}

/** `html` with the card's tags in its <head>, and its <title> set to the card's. Unchanged without a </head>. */
export const withCard = (html: string, card: ShareCard, pageUrl: string, origin: string): string => {
  const end = html.search(/<\/head>/i)
  if (end < 0) return html
  const titled = card === GENERIC_CARD ? "Nawah" : `${card.title} · Nawah`
  const head = html.slice(0, end).replace(/<title>[\s\S]*?<\/title>/i, "")
  return `${head}<title>${escapeHtml(titled)}</title>${cardTags(card, pageUrl, origin)}${html.slice(end)}`
}
