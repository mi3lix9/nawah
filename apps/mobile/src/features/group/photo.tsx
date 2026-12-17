import type { Group } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { useEffect, useState } from "react"
import { Image } from "react-native"
import { useSession } from "../../bridge/provider.tsx"
import { Avatar } from "../../components/ui.tsx"
import { photoCache, photoKey, photoUri } from "./logic.ts"

// Data URIs by `photoKey` (groupId + photoUpdatedAt), up to ~20 × 700 KB, for one account's session at a time.
const cache = photoCache(20)
/** The account whose photos the cache holds (an id, so no Session object outlives sign-out). */
let owner: string | null = null
/** A different account starts with an empty cache. */
const ownCache = (accountId: string) => {
  if (owner !== accountId) cache.clear()
  owner = accountId
}
export const rememberPhoto = (g: Group, uri: string) => {
  const key = photoKey(g)
  if (key) cache.set(key, uri)
}

/** The Group's photo as a data URI, fetched once per photo version; null without one (or while loading). */
const useGroupPhoto = (g: Group) => {
  const session = useSession()
  const key = photoKey(g)
  // The URI lives in state: a render must not depend on the mutable cache alone (the React Compiler memoizes it).
  const [loaded, setLoaded] = useState<{ readonly key: string; readonly uri: string } | null>(null)
  useEffect(() => {
    ownCache(session.accountId)
    if (!key) return
    const hit = cache.get(key)
    if (hit) return setLoaded({ key, uri: hit })
    let live = true
    // A failed fetch keeps the initials tile; the next photo version tries again.
    session.call("groups.photo", { groupId: g.id }).then(
      (p) => {
        const uri = photoUri(p)
        if (owner === session.accountId) cache.set(key, uri)
        if (live) setLoaded({ key, uri })
      },
      () => {},
    )
    return () => void (live = false)
  }, [session, key, g.id])
  if (!key) return null
  return loaded?.key === key ? loaded.uri : (owner === session.accountId && cache.peek(key)) || null
}

/** The Group photo, or its initials on a colored square as before. */
export const GroupAvatar = ({ group, size }: { group: Group; size: number }) => {
  const uri = useGroupPhoto(group)
  return uri ? (
    <Image
      source={{ uri }}
      accessibilityIgnoresInvertColors
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }}
    />
  ) : (
    <Avatar name={group.name} color={colorFor(group.name)} shape="square" size={size} />
  )
}
