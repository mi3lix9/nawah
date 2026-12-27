// Web: picks an image with a file input and encodes it on a canvas (apps/web commands.ts squarePhoto and
// platform/wallpaper.ts downscale).
import { MAX_PHOTO_BYTES } from "@nawah/contracts"
import { palette } from "@nawah/ui/tokens"
import { MAX_FILE_BYTES, MAX_IMAGE_CHARS, type Picked, PHOTO_SIZE, type PickProblem } from "./photoShared.ts"

export * from "./photoShared.ts"

/** Opens the file picker; resolves the chosen file, or null when cancelled. */
const chooseFile = () =>
  new Promise<File | null>((resolve) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = "image/*"
    input.addEventListener("change", () => resolve(input.files?.[0] ?? null))
    input.addEventListener("cancel", () => resolve(null))
    input.click()
  })

const problemOf = (file: File): PickProblem | null =>
  !file.type.startsWith("image/") ? "notImage" : file.size > MAX_FILE_BYTES ? "tooBig" : null

const draw = async (file: File, square: boolean) => {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const k = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement("canvas")
  canvas.width = square ? PHOTO_SIZE : Math.round(bitmap.width * k)
  canvas.height = square ? PHOTO_SIZE : Math.round(bitmap.height * k)
  const ctx = canvas.getContext("2d")!
  // JPEG has no alpha: a transparent PNG would turn black.
  ctx.fillStyle = palette.light.bg
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  if (square)
    ctx.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      PHOTO_SIZE,
      PHOTO_SIZE,
    )
  else ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas
}

/** An account photo: the middle square at 512 px, JPEG base64 under MAX_PHOTO_BYTES. */
export const pickPhoto = async (): Promise<Picked<string>> => {
  const file = await chooseFile()
  if (!file) return null
  const problem = problemOf(file)
  if (problem) return { problem }
  const canvas = await draw(file, true)
  for (const quality of [0.9, 0.8, 0.7, 0.6, 0.5, 0.4]) {
    const url = canvas.toDataURL("image/jpeg", quality)
    const data = url.slice(url.indexOf(",") + 1)
    if ((data.length * 3) / 4 <= MAX_PHOTO_BYTES) return { data }
  }
  return { problem: "tooBig" }
}

/** A wallpaper photo: at most 1600 px, a JPEG data URL that fits localStorage. */
export const pickWallpaper = async (): Promise<Picked<string>> => {
  const file = await chooseFile()
  if (!file) return null
  const problem = problemOf(file)
  if (problem) return { problem }
  const canvas = await draw(file, false)
  for (const quality of [0.85, 0.75, 0.6, 0.45]) {
    const url = canvas.toDataURL("image/jpeg", quality)
    if (url.length <= MAX_IMAGE_CHARS) return { data: url }
  }
  return { problem: "tooBig" }
}
