// Native: the system photo picker (square crop for account photos), read back as base64.
import { MAX_PHOTO_BYTES } from "@nawah/contracts"
import { One } from "one"
import { MAX_IMAGE_CHARS, type Picked } from "./photoShared.ts"

export * from "./photoShared.ts"

const toBase64 = (bytes: Uint8Array) => {
  let s = ""
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

const pick = async (square: boolean, quality: number) => {
  const r = await One.ImagePicker.launchLibrary({
    mediaTypes: "images",
    quality,
    ...(square ? { allowsEditing: true, aspect: [1, 1] as [number, number] } : {}),
  })
  const asset = r.canceled ? undefined : r.assets?.[0]
  if (!asset) return null
  const bytes = new Uint8Array(await (await fetch(asset.uri)).arrayBuffer())
  return { bytes, type: asset.mimeType ?? "image/jpeg" }
}

/** An account photo: JPEG base64 under MAX_PHOTO_BYTES. */
export const pickPhoto = async (): Promise<Picked<string>> => {
  const p = await pick(true, 0.6)
  if (!p) return null
  return p.bytes.length <= MAX_PHOTO_BYTES ? { data: toBase64(p.bytes) } : { problem: "tooBig" }
}

/** A wallpaper photo: a data URL that fits localStorage. */
export const pickWallpaper = async (): Promise<Picked<string>> => {
  const p = await pick(false, 0.5)
  if (!p) return null
  const url = `data:${p.type};base64,${toBase64(p.bytes)}`
  return url.length <= MAX_IMAGE_CHARS ? { data: url } : { problem: "tooBig" }
}
