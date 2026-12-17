// A wallpaper photo of this device: downscaled to a JPEG data URL and kept in localStorage, never in the theme JSON.
import { readPref } from "../client/session.ts"

const KEY = "chatWallpaper.image"
/** Longest side after downscaling, in px. */
const MAX_SIDE = 1600
/** Accepted file size before downscaling: a phone photo fits, a 40 MB RAW does not. */
export const MAX_FILE_BYTES = 15 * 1024 * 1024
/** The stored data URL's length: well inside localStorage's ~5 MB, with room for the rest of the app. */
export const MAX_IMAGE_CHARS = 1_500_000

export type ImageProblem = "notImage" | "tooBig"

/** Why a picked file can't be a wallpaper, before reading it; null when it can. */
export const fileProblem = (file: { readonly type: string; readonly size: number }): ImageProblem | null =>
  !file.type.startsWith("image/") ? "notImage" : file.size > MAX_FILE_BYTES ? "tooBig" : null

/** Scales to MAX_SIDE and encodes JPEG, lowering quality until it fits MAX_IMAGE_CHARS. */
export const downscale = async (file: File): Promise<string> => {
  const bitmap = await createImageBitmap(file)
  const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(bitmap.width * k)
  canvas.height = Math.round(bitmap.height * k)
  const ctx = canvas.getContext("2d")!
  ctx.fillStyle = "#fff"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  for (const quality of [0.85, 0.75, 0.6, 0.45]) {
    const url = canvas.toDataURL("image/jpeg", quality)
    if (url.length <= MAX_IMAGE_CHARS) return url
  }
  throw new Error("tooBig")
}

export const savedWallpaperImage = (): string | null => {
  const v = readPref(KEY)
  return v?.startsWith("data:image/") ? v : null
}

/** Shows the photo behind every chat, or none. */
export const showWallpaperImage = (image: string | null) => {
  const root = document.documentElement.style
  if (image) document.documentElement.dataset["wallpaperPhoto"] = ""
  else delete document.documentElement.dataset["wallpaperPhoto"]
  // The dim (dark mode only) is a token of the theme, so it follows light/dark without touching this.
  if (image)
    root.setProperty(
      "--wallpaper-image",
      `linear-gradient(var(--wallpaper-dim), var(--wallpaper-dim)), url("${image}") center / cover no-repeat`,
    )
  else root.removeProperty("--wallpaper-image")
}

/** Shows the photo and keeps it; false when storage refused it (quota). */
export const applyWallpaperImage = (image: string | null): boolean => {
  showWallpaperImage(image)
  try {
    if (image) globalThis.localStorage?.setItem(`nawah.${KEY}`, image)
    else globalThis.localStorage?.removeItem(`nawah.${KEY}`)
    return true
  } catch {
    return false
  }
}
