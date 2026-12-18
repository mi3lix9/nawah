// Media URLs carry a ticket that lasts an hour: resolve each id once per account and reuse it for 50 minutes.
import { useEffect, useState } from "react"
import { useSession } from "../../../bridge/provider.tsx"

const TTL = 50 * 60 * 1000
const cache = new Map<string, { readonly url: string; readonly at: number }>()

const fresh = (key: string) => {
  const hit = cache.get(key)
  return hit && Date.now() - hit.at < TTL ? hit.url : null
}

/** A loadable URL for a media id, or null until it resolves. */
export const useMediaUrl = (id: string | null) => {
  const session = useSession()
  const key = `${session.accountId}:${id}`
  const [got, setGot] = useState<{ key: string; url: string } | null>(null)
  const cached = id ? fresh(key) : null
  useEffect(() => {
    if (!id || cached) return
    let live = true
    session.mediaUrl(id).then(
      (url) => {
        cache.set(key, { url, at: Date.now() })
        if (live) setGot({ key, url })
      },
      () => {}, // the tile stays a placeholder
    )
    return () => void (live = false)
  }, [key, cached]) // eslint-disable-line react-hooks/exhaustive-deps
  return cached ?? (got?.key === key ? got.url : null)
}

/** The same, as a promise, for a player that loads on first tap. */
export const resolveMediaUrl = async (session: ReturnType<typeof useSession>, id: string) => {
  const key = `${session.accountId}:${id}`
  const hit = fresh(key)
  if (hit) return hit
  const url = await session.mediaUrl(id)
  cache.set(key, { url, at: Date.now() })
  return url
}
