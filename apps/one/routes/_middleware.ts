// Every page's HTML gets a share card (src/app/shareCard.ts): a public channel or an invite link shows its own name,
// photo and counts, from the Nawah server's `GET /api/og`; any other page shows Nawah's. Runs on the server only.
import { PolicyDoc, type PolicyPage } from "@nawah/contracts"
import { Schema } from "effect"
import { createMiddleware } from "one"
import { htmlOf } from "../src/app/htmlBody.ts"
import { policyPageOf, withPolicy } from "../src/app/policyHtml.ts"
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

/** The server's own text, for a reader without JavaScript; null when there is none, or it takes more than 2 s. */
const policyFor = async (page: PolicyPage, lang: string, server: string): Promise<PolicyDoc | null> => {
  try {
    const res = await fetch(`${server}/api/policies/${page}?lang=${lang}`, { signal: AbortSignal.timeout(2000) })
    return res.ok ? Schema.decodeUnknownSync(PolicyDoc)(await res.json()) : null
  } catch {
    return null
  }
}

export default createMiddleware(async ({ request, next }) => {
  const response = await next()
  if (!response || request.method !== "GET" || !response.headers.get("content-type")?.includes("text/html"))
    return response
  const url = new URL(request.url)
  const server = (process.env.ONE_PUBLIC_NAWAH_URL || url.origin).replace(/\/+$/, "")
  const html = await htmlOf(response)
  if (html === null) return response
  const page = policyPageOf(url.pathname)
  const lang = url.searchParams.get("lang") ?? request.headers.get("accept-language")?.trim().toLowerCase()
  const policy = page && (await policyFor(page, lang?.startsWith("ar") ? "ar" : "en", server))
  const card = policy ? { ...GENERIC_CARD, title: policy.title } : await cardFor(url.pathname, server)
  // The new body is plain HTML: keeping the precompressed page's `content-encoding: br` left browsers a blank page.
  const headers = new Headers(response.headers)
  headers.delete("content-length")
  headers.delete("content-encoding")
  return new Response(withCard(policy ? withPolicy(html, policy) : html, card, url.href, url.origin), {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
})
