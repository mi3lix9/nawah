// Photo rules for Groups, people and Bots: cache keys, the cache, data URIs, the size check. No React here.
import { type ConversationMembers, MAX_PHOTO_BYTES, type Photo } from "@nawah/contracts"

/** A Group, person or Bot: its id is prefixed (g_, p_, b_), so one cache holds them all. */
export type HasPhoto = { readonly id: string; readonly photoUpdatedAt: number | null }

/** The cache key for a photo fetch; null when there is no photo to fetch. */
export const photoKey = (x: HasPhoto) => (x.photoUpdatedAt === null ? null : `${x.id}:${x.photoUpdatedAt}`)

/** Photos by `photoKey`, the `limit` most recently used; a new photo replaces the same owner's old one. */
export const photoCache = (limit: number) => {
  const m = new Map<string, string>()
  return {
    get: (key: string) => {
      const v = m.get(key)
      if (v !== undefined) {
        m.delete(key)
        m.set(key, v)
      }
      return v
    },
    /** Reads without touching the eviction order (safe during render). */
    peek: (key: string) => m.get(key),
    set: (key: string, uri: string) => {
      const owner = key.slice(0, key.lastIndexOf(":") + 1)
      for (const k of m.keys()) if (k.startsWith(owner)) m.delete(k)
      m.set(key, uri)
      if (m.size > limit) m.delete(m.keys().next().value!)
    },
    clear: () => m.clear(),
  }
}

export const photoUri = (p: Photo) => `data:${p.contentType};base64,${p.data}`

/** Whether base64 decodes to at most MAX_PHOTO_BYTES, the server's limit. */
export const fitsPhoto = (base64: string) =>
  (base64.length / 4) * 3 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0) <= MAX_PHOTO_BYTES

/** A message author among a conversation's people and Bots, for their photo. */
export const memberOf = (members: ConversationMembers | undefined, id: string): HasPhoto | undefined =>
  members?.people.find((p) => p.person.id === id)?.person ?? members?.bots.find((b) => b.bot.id === id)?.bot
