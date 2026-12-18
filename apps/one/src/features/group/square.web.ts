// Web: the web app's canvas crop (apps/web/src/app/commands.ts squarePhoto), so a transparent PNG lands on white.
import { MAX_PHOTO_BYTES } from "@nawah/contracts"
import { bytesToBase64, PHOTO_SIZE, QUALITIES } from "./photo.ts"

export const squarePhoto = async (a: { uri: string }) => {
  const bitmap = await createImageBitmap(await (await fetch(a.uri)).blob())
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = PHOTO_SIZE
  const ctx = canvas.getContext("2d")!
  // JPEG has no alpha: a transparent PNG would turn black.
  ctx.fillStyle = "#fff"
  ctx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE)
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE)
  bitmap.close()
  for (const quality of QUALITIES) {
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", quality))
    if (blob && blob.size <= MAX_PHOTO_BYTES) return bytesToBase64(new Uint8Array(await blob.arrayBuffer()))
  }
  throw new Error("too big")
}
