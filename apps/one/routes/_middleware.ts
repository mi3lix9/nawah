// Every page's HTML gets a share card (src/app/shareCard.ts): a public channel or an invite link shows its own name,
// photo and counts, from the Nawah server's `GET /api/og`; any other page shows Nawah's. Runs on the server only.
import { createMiddleware } from "one"
import { htmlOf } from "../src/app/htmlBody.ts"
import { GENERIC_CARD, hasOwnCard, type ShareCard, withCard } from "../src/app/shareCard.ts"

const CACHE_MS = 60_000
const cache = new Map<string, { card: ShareCard; at: number }>()

/** The server's card for `pathname`, else Nawah's. Never waits more than 2 s or fails the page. */
const cardFor = async (pathname: string, server: string): Promise<ShareCard> => {
  if (!hasOwnCard(pathname)) return GENERIC_CARD
  const kept = cache.get(pathname)
  if (kept && Date.now() - kept.at < CACHE_MS) return kept.card
  let card = GENERIC_CARD
  try {
    const res = await fetch(`${server}/api/og?path=${encodeURIComponent(pathname)}`, {
      signal: AbortSignal.timeout(2000),
    })
    if (res.ok) {
      const body = (await res.json()) as Partial<ShareCard>
      if (typeof body.title === "string" && typeof body.description === "string")
        card = { title: body.title, description: body.description, image: body.image ?? null }
    }
  } catch {
    card = GENERIC_CARD
  }
  if (cache.size > 1000) cache.clear()
  cache.set(pathname, { card, at: Date.now() })
  return card
}

export default createMiddleware(async ({ request, next }) => {
  const response = await next()
  if (!response || request.method !== "GET" || !response.headers.get("content-type")?.includes("text/html"))
    return response
  const url = new URL(request.url)
  const server = (process.env.ONE_PUBLIC_NAWAH_URL || url.origin).replace(/\/+$/, "")
  const html = await htmlOf(response)
  if (html === null) return response
  const card = await cardFor(url.pathname, server)
  // The new body is plain HTML: keeping the precompressed page's `content-encoding: br` left browsers a blank page.
  const headers = new Headers(response.headers)
  headers.delete("content-length")
  headers.delete("content-encoding")
  return new Response(withCard(html, card, url.href, url.origin), {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
})
