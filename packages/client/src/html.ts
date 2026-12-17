import type { Message } from "@nawah/contracts"

/**
 * What a Bot's page may load. No network calls, forms, frames or <base>; scripts, styles and fonts only
 * from the page itself and a few public CDNs.
 */
export const HTML_CSP =
  "default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com; " +
  "style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; " +
  "img-src data: blob: https:; media-src data: blob:; connect-src 'none'; form-action 'none'; frame-src 'none'; base-uri 'none'"

/** The only attribute value an iframe showing a Bot's page gets: scripts, in an opaque origin. */
export const HTML_SANDBOX = "allow-scripts"

export const HEIGHT_MESSAGE = "nawah:html-height"
export const HTML_HEIGHT = { min: 80, max: 2000, initial: 320 } as const

// Reports the page's height to its host each time it changes; runs before any of the Bot's code. An iframe posts to
// its parent; a React Native WebView only takes a string, through the bridge it injects.
const POST = {
  iframe: 'parent.postMessage(m,"*")',
  webview: "window.ReactNativeWebView.postMessage(JSON.stringify(m))",
} as const
const heightScript = (host: keyof typeof POST) =>
  `<script>(()=>{const d=document.documentElement,p=()=>{const m={type:"${HEIGHT_MESSAGE}",height:Math.ceil(d.getBoundingClientRect().height)};${POST[host]}};new ResizeObserver(p).observe(d);addEventListener("load",p)})()</script>`

/**
 * The `srcdoc` for a Bot's page: our doctype, then the CSP meta before anything of the Bot's (a CSP meta only
 * covers what follows it, and a later one can only tighten it), the theme's color-scheme and the height reporter.
 * The Bot's own leading doctype (after a BOM, spaces or comments) is dropped; its <html>/<head> tags then merge in.
 */
export const sandboxedHtml = (source: string, theme: "light" | "dark", host: "iframe" | "webview" = "iframe") =>
  `<!doctype html><html style="color-scheme:${theme === "dark" ? "dark" : "light"}"><head>` +
  `<meta http-equiv="Content-Security-Policy" content="${HTML_CSP}">` +
  `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${heightScript(host)}` +
  source.replace(/^\uFEFF?(?:\s|<!--[\s\S]*?-->)*<!doctype[^>]*>/i, "")

/** The height a page reported, clamped; null for any other message. The caller checks it came from that iframe. */
export const htmlHeight = (data: unknown): number | null => {
  if (typeof data !== "object" || data === null) return null
  const { type, height } = data as { type?: unknown; height?: unknown }
  if (type !== HEIGHT_MESSAGE || typeof height !== "number" || !Number.isFinite(height)) return null
  return Math.min(HTML_HEIGHT.max, Math.max(HTML_HEIGHT.min, Math.round(height)))
}

/**
 * What to do on each `load` of a Bot's iframe. The first load is our srcdoc. Any later one means the page navigated
 * its frame (a link, `location`, a meta refresh), out from under the CSP: load the srcdoc again once, and if the
 * page leaves a second time, empty the frame for good.
 */
export const pageLoadGuard = () => {
  let loads = 0
  return (): "keep" | "restore" | "empty" => {
    loads++
    // 1: our page. 2: it left, restore. 3: the restored page. 4+: it left again.
    return loads === 1 || loads === 3 ? "keep" : loads === 2 ? "restore" : "empty"
  }
}

/** A message's text wherever it's shown as text (previews, quotes, search): a page shows its title, never its HTML. */
export const messageText = (m: Pick<Message, "kind" | "body" | "ref">) =>
  m.kind === "bot-html" ? `📄 ${m.ref ?? ""}`.trim() : m.body
