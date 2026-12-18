// Native: the middle square at 512 px as JPEG through One.ImageManipulator, lowering quality until it fits.
// JPEG has no alpha; Android's encoder draws a transparent PNG's clear pixels black (the web fills them white).
import { MAX_PHOTO_BYTES } from "@nawah/contracts"
import { One } from "one"
import { bytesToBase64, PHOTO_SIZE, QUALITIES } from "./photo.ts"

export const squarePhoto = async (a: { uri: string; width: number; height: number }) => {
  const side = Math.min(a.width, a.height)
  for (const quality of QUALITIES) {
    const out = await One.ImageManipulator.transform(a.uri, {
      crop: { x: Math.floor((a.width - side) / 2), y: Math.floor((a.height - side) / 2), width: side, height: side },
      resize: { width: PHOTO_SIZE, height: PHOTO_SIZE },
      format: "jpeg",
      quality,
    })
    if (out.size <= MAX_PHOTO_BYTES) return bytesToBase64(new Uint8Array(await (await fetch(out.uri)).arrayBuffer()))
  }
  throw new Error("too big")
}
