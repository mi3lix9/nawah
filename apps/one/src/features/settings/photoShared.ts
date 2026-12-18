// Photos as the web shows them (apps/web features/group/photo.ts): a person's or Bot's photo, loaded once per
// `photoKey` and kept as a data URL (portable: no object URLs on native).
import { useEffect, useSyncExternalStore } from "react"
import { useSession } from "../../session/provider.tsx"

export const PHOTO_SIZE = 512
/** Accepted file size before encoding: a phone photo fits, a 40 MB RAW does not. */
export const MAX_FILE_BYTES = 15 * 1024 * 1024
/** A wallpaper data URL's length: well inside localStorage's ~5 MB. */
export const MAX_IMAGE_CHARS = 1_500_000

export type PickProblem = "notImage" | "tooBig"
/** null: cancelled. */
export type Picked<A> = { readonly data: A } | { readonly problem: PickProblem } | null

type Photoable = { readonly id: string; readonly photoUpdatedAt: number | null }

/** The cache key: a new photo gets a new `photoUpdatedAt`, so a new key. */
export const photoKey = (x: Photoable) => (x.photoUpdatedAt === null ? null : `${x.id}:${x.photoUpdatedAt}`)

const urls = new Map<string, string>()
const loading = new Set<string>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

/** Shows a photo I just uploaded at once, without fetching it back. */
export const putPhoto = (key: string | null, url: string) => {
  if (!key) return
  urls.set(key, url)
  listeners.forEach((l) => l())
}

/** The photo's URL, or null while there is none (or it hasn't loaded, or failed: the initials show). */
export const usePhoto = (x: Photoable | null | undefined): string | null => {
  const session = useSession()
  const key = x ? photoKey(x) : null
  const url = useSyncExternalStore(subscribe, () => (key ? (urls.get(key) ?? null) : null))
  useEffect(() => {
    if (!key || !x || urls.has(key) || loading.has(key)) return
    loading.add(key)
    session
      .call("accounts.photo", { memberId: x.id as never })
      .then((p) => putPhoto(key, `data:${p.contentType};base64,${p.data}`))
      .catch(() => putPhoto(key, ""))
      .finally(() => loading.delete(key))
  }, [session, key, x])
  return url || null
}
