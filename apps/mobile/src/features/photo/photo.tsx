import type { Group, Photo } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { ImageManipulator, SaveFormat } from "expo-image-manipulator"
import * as ImagePicker from "expo-image-picker"
import { type ComponentProps, useEffect, useState } from "react"
import { StyleSheet, View } from "react-native"
import { useSession } from "../../bridge/provider.tsx"
import { Avatar, Button, ErrorText } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { fitsPhoto, type HasPhoto, photoCache, photoKey, photoUri } from "./logic.ts"

// Data URIs by `photoKey` (id + photoUpdatedAt), up to ~40 × 700 KB, for one account's session at a time.
const cache = photoCache(40)
/** The account whose photos the cache holds (an id, so no Session object outlives sign-out). */
let owner: string | null = null
/** A different account starts with an empty cache. */
const ownCache = (accountId: string) => {
  if (owner !== accountId) cache.clear()
  owner = accountId
}
export const rememberPhoto = (x: HasPhoto, uri: string) => {
  const key = photoKey(x)
  if (key) cache.set(key, uri)
}

/** The photo of a Group, person or Bot as a data URI, fetched once per photo version; null without one (or while loading). */
const usePhoto = (x: HasPhoto | undefined) => {
  const session = useSession()
  const key = x ? photoKey(x) : null
  const id = x?.id
  // The URI lives in state: a render must not depend on the mutable cache alone (the React Compiler memoizes it).
  const [loaded, setLoaded] = useState<{ readonly key: string; readonly uri: string } | null>(null)
  useEffect(() => {
    ownCache(session.accountId)
    if (!key || !id) return
    const hit = cache.get(key)
    if (hit) return setLoaded({ key, uri: hit })
    let live = true
    // A failed fetch keeps the initials tile; the next photo version tries again.
    const fetch = id.startsWith("g_")
      ? session.call("groups.photo", { groupId: id as never })
      : session.call("accounts.photo", { memberId: id as never })
    fetch.then(
      (p) => {
        const uri = photoUri(p)
        if (owner === session.accountId) cache.set(key, uri)
        if (live) setLoaded({ key, uri })
      },
      () => {},
    )
    return () => void (live = false)
  }, [session, key, id])
  if (!key) return null
  return loaded?.key === key ? loaded.uri : (owner === session.accountId && cache.peek(key)) || null
}

/** The Group photo, or its initials on a colored square as before. */
export const GroupAvatar = ({ group, size }: { group: Group; size: number }) => (
  <Avatar name={group.name} color={colorFor(group.name)} shape="square" size={size} uri={usePhoto(group)} />
)

/** A person's or Bot's photo, or their initials (or Bot icon) tile; the dot stays either way. */
export const MemberAvatar = ({ member, ...o }: ComponentProps<typeof Avatar> & { member: HasPhoto | undefined }) => (
  <Avatar {...o} uri={usePhoto(member)} />
)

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
  throw new Error(t("settings.tooBig"))
}

/** "Change photo" / "Remove photo" for a person or Bot, as Group settings draws them: `save` sends it, `onSaved` shows it. */
export const PhotoButtons = <T extends HasPhoto>({
  has,
  save,
  onSaved,
}: {
  has: boolean
  save: (photo: Photo | null) => Promise<T>
  onSaved: (x: T) => void
}) => {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = (f: () => Promise<T | null>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    f().then(
      (x) => (x && onSaved(x), setBusy(false)),
      (e: Error) => (setError(e.message), setBusy(false)),
    )
  }
  const change = () =>
    run(async () => {
      const data = await pickPhoto()
      if (!data) return null
      const photo = { contentType: "image/jpeg", data } as const
      const x = await save(photo)
      // Cached before the store changes, so the new photo shows without a fetch.
      rememberPhoto(x, photoUri(photo))
      return x
    })
  return (
    <>
      <View style={s.buttons}>
        <Button label={t("settings.changePhoto")} kind="plain" disabled={busy} onPress={change} />
        {has ? (
          <Button
            label={t("settings.removePhoto")}
            kind="danger"
            disabled={busy}
            onPress={() => run(() => save(null))}
          />
        ) : null}
      </View>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </>
  )
}

const s = StyleSheet.create({ buttons: { flexDirection: "row", gap: 8 } })
