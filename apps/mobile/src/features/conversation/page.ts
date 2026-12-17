// Pure rules for a Bot's page in a React Native WebView. The view is `page.tsx`.
import { htmlMessage, type HtmlMessage } from "@nawah/client"

/**
 * Whether a Bot's page WebView may load a URL: only its own first load (our HTML, at about:blank). Every later one
 * (a link, `location`, a meta refresh, `window.open`, a frame) is refused, so the page never leaves its CSP.
 * One guard per loaded page.
 */
export const pageNavigation = () => {
  let loaded = false
  return (url: string): boolean => {
    const first = !loaded
    loaded = true
    return first && /^about:(blank|srcdoc)$/.test(url)
  }
}

/** A message from the page's host script through the WebView bridge (a JSON string); null for anything else. */
export const pageMessage = (data: string): HtmlMessage | null => {
  try {
    return htmlMessage(JSON.parse(data))
  } catch {
    return null
  }
}
