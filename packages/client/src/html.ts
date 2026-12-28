import { isStickerOnly, type Message } from "@nawah/contracts"
import { contentSummary } from "./content.ts"
import { tClient } from "./messages.ts"
import { bodyWords } from "./serverWords.ts"

/**
 * What a Bot's page may load. No network calls, forms, frames, <base> or remote images (an image URL is an outbound
 * channel: the images written in its source are put in as data: URIs instead, see pageImages.ts); scripts, styles and fonts only from the page itself and a few public CDNs.
 */
export const HTML_CSP =
  "default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com; " +
  "style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; " +
  "img-src data: blob:; media-src data: blob:; connect-src 'none'; form-action 'none'; frame-src 'none'; base-uri 'none'"

/** The only attribute value an iframe showing a Bot's page gets: scripts, in an opaque origin. */
export const HTML_SANDBOX = "allow-scripts"

export const HEIGHT_MESSAGE = "nawah:html-height"
/** Sent as the page's document goes away (`pagehide`): it navigated, so the CSP no longer covers what is shown. */
export const LEAVE_MESSAGE = "nawah:html-leave"
export const HTML_HEIGHT = { min: 80, max: 2000, initial: 320 } as const

// Runs before any of the Bot's code, so the Bot can't unhook it. Reports the page's height each time it changes, and
// that the page is leaving, on any navigation (even one started while it parses). An iframe posts to its parent; a
// React Native WebView only takes a string, through the bridge it injects.
const POST = {
  iframe: 'const P=parent,post=m=>P.postMessage(m,"*")',
  webview: "const B=window.ReactNativeWebView,post=m=>B.postMessage(JSON.stringify(m))",
} as const
const hostScript = (host: keyof typeof POST, token: string) =>
  `<script>(()=>{${POST[host]};const d=document.documentElement,p=()=>post({type:"${HEIGHT_MESSAGE}",height:Math.ceil(d.getBoundingClientRect().height)});` +
  `addEventListener("pagehide",()=>post({type:"${LEAVE_MESSAGE}",token:${JSON.stringify(token).replace(/</g, "\\u003c")}}));new ResizeObserver(p).observe(d);addEventListener("load",p)})()</script>`

/** The Bot's source without its leading doctype (after a BOM, spaces or comments). A linear scan: no regex backtracking. */
const withoutDoctype = (source: string) => {
  let i = source.charCodeAt(0) === 0xfeff ? 1 : 0
  for (;;) {
    while (i < source.length && /\s/.test(source[i]!)) i++
    if (!source.startsWith("<!--", i)) break
    const end = source.indexOf("-->", i + 4)
    if (end < 0) return source
    i = end + 3
  }
  if (source.slice(i, i + 9).toLowerCase() !== "<!doctype") return source
  const end = source.indexOf(">", i)
  return end < 0 ? source : source.slice(end + 1)
}

/**
 * The `srcdoc` for a Bot's page: our doctype, then the CSP meta before anything of the Bot's (a CSP meta only
 * covers what follows it, and a later one can only tighten it), the theme's color-scheme and the host script.
 * The Bot's own leading doctype is dropped; its <html>/<head> tags then merge in.
 */
export const sandboxedHtml = (
  source: string,
  theme: "light" | "dark",
  host: "iframe" | "webview" = "iframe",
  /** Sent with the leave message: by the time it arrives the page is gone and the message has no source to check. */
  token = "",
) =>
  `<!doctype html><html style="color-scheme:${theme === "dark" ? "dark" : "light"}"><head>` +
  `<meta http-equiv="Content-Security-Policy" content="${HTML_CSP}">` +
  `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${hostScript(host, token)}` +
  withoutDoctype(source)

export type HtmlMessage =
  | { readonly type: "height"; readonly height: number }
  | { readonly type: "leave"; readonly token: string }

/** A message from a page's host script: its height (clamped) or that it is leaving; null for anything else. The caller checks it came from that page. */
export const htmlMessage = (data: unknown): HtmlMessage | null => {
  if (typeof data !== "object" || data === null) return null
  const { type, height, token } = data as { type?: unknown; height?: unknown; token?: unknown }
  if (type === LEAVE_MESSAGE) return typeof token === "string" ? { type: "leave", token } : null
  if (type !== HEIGHT_MESSAGE || typeof height !== "number" || !Number.isFinite(height)) return null
  return { type: "height", height: Math.min(HTML_HEIGHT.max, Math.max(HTML_HEIGHT.min, Math.round(height))) }
}

/**
 * What to do each time a page leaves: the first time, show it again from its source; after that, empty it for good
 * (a page that keeps leaving is trying to get out from under its CSP).
 */
export const pageLeaveGuard = () => {
  let left = 0
  return (): "restore" | "empty" => (++left === 1 ? "restore" : "empty")
}

/**
 * A message's text wherever it's shown as text (previews, quotes, search): a page shows its title, never its HTML; a
 * sticker sent big says so after its emoji. Stickers inside text read as their emoji.
 */
export const messageText = (
  m: Pick<Message, "kind" | "body" | "ref" | "content"> & Partial<Pick<Message, "stickers">>,
) =>
  m.kind === "bot-html"
    ? `📄 ${m.ref ?? ""}`.trim()
    : m.content
      ? contentSummary(m.content, m.body)
      : m.stickers && isStickerOnly(m.body, m.stickers)
        ? tClient("sticker.preview", { emoji: m.body })
        : bodyWords(m)

/** The same on one plain line, for lists and results: bold, italics and code marks go. */
export const messageLine = (m: Parameters<typeof messageText>[0]) => messageText(m).replace(/\*\*|__|`/g, "")
