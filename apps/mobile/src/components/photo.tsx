import { personPhotoKey, type Who } from "@nawah/client"
import type { GroupPhoto, Person, PersonId } from "@nawah/contracts"
import type { Dot } from "@nawah/ui/names"
import { ImageManipulator, SaveFormat } from "expo-image-manipulator"
import * as ImagePicker from "expo-image-picker"
import { useEffect, useState } from "react"
import { useSession } from "../bridge/provider.tsx"
import { fitsPhoto, photoCache, photoUri } from "../features/group/logic.ts"
import { Avatar } from "./ui.tsx"

// Group and person photos as data URIs by key (`<groupId>:<at>`, `p:<personId>:<at>`), up to ~40 × 700 KB,
// for one account's session at a time.
const cache = photoCache(40)
/** The account whose photos the cache holds (an id, so no Session object outlives sign-out). */
let owner: string | null = null
/** A different account starts with an empty cache. */
const ownCache = (accountId: string) => {
  if (owner !== accountId) cache.clear()
  owner = accountId
}
export const rememberPhoto = (key: string | null, uri: string) => key && cache.set(key, uri)

/** The photo at `key` as a data URI, fetched once per photo version; null without one (or while loading). */
export const usePhoto = (key: string | null, load: () => Promise<GroupPhoto>) => {
  const session = useSession()
  // The URI lives in state: a render must not depend on the mutable cache alone (the React Compiler memoizes it).
  const [loaded, setLoaded] = useState<{ readonly key: string; readonly uri: string } | null>(null)
  useEffect(() => {
    ownCache(session.accountId)
    if (!key) return
    const hit = cache.get(key)
    if (hit) return setLoaded({ key, uri: hit })
    let live = true
    // A failed fetch keeps the initials; the next photo version tries again.
    load().then(
      (p) => {
        const uri = photoUri(p)
        if (owner === session.accountId) cache.set(key, uri)
        if (live) setLoaded({ key, uri })
      },
      () => {},
    )
    return () => void (live = false)
    // `load` is a fresh closure each render; the key names what it loads.
  }, [session, key])
  if (!key) return null
  return loaded?.key === key ? loaded.uri : (owner === session.accountId && cache.peek(key)) || null
}

/** A person's photo, or their initials on their color as before. */
export const PersonAvatar = ({ person, size, dot }: { person: Person; size: number; dot?: Dot | null }) => {
  const session = useSession()
  const photo = usePhoto(personPhotoKey(person), () => session.call("people.photo", { personId: person.id }))
  return <Avatar name={person.displayName} color={person.avatarColor} size={size} dot={dot} photo={photo} />
}

/** A message author or mention candidate: a person's photo when they have one, else their initials (or the Bot icon). */
export const WhoAvatar = ({ who, size }: { who: Who; size: number }) => {
  const session = useSession()
  const photo = usePhoto(personPhotoKey(who), () => session.call("people.photo", { personId: who.id as PersonId }))
  return <Avatar name={who.name} color={who.color} bot={who.bot} size={size} photo={photo} />
}

/** Square crop in the picker, then 512 px JPEG, lowering quality until it fits the server's 512 KB. */
export const pickPhoto = async (): Promise<string | null> => {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: [1, 1],
  })
  const asset = picked.canceled ? null : picked.assets[0]
  if (!asset) return null
  const image = await ImageManipulator.manipulate(asset.uri).resize({ width: 512, height: 512 }).renderAsync()
  for (const compress of [0.8, 0.6, 0.4]) {
    const out = await image.saveAsync({ format: SaveFormat.JPEG, compress, base64: true })
    if (out.base64 && fitsPhoto(out.base64)) return out.base64
  }
  throw new Error("That photo is too big, even at 512 px.")
}
