const startsWith = (bytes: Uint8Array, signature: ReadonlyArray<number>, at = 0) =>
  signature.every((byte, i) => bytes[at + i] === byte)

/** The first bytes a type must have. Other images were sniffed when they were uploaded. */
const SIGNATURES: Readonly<Record<string, (b: Uint8Array) => boolean>> = {
  "image/apng": (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "video/webm": (b) => startsWith(b, [0x1a, 0x45, 0xdf, 0xa3]),
  // "ftyp", after the box's size.
  "video/mp4": (b) => startsWith(b, [0x66, 0x74, 0x79, 0x70], 4),
}

type Json = null | boolean | number | string | ReadonlyArray<Json> | { readonly [key: string]: Json }

const isObject = (v: Json | undefined): v is { readonly [key: string]: Json } =>
  typeof v === "object" && v !== null && !Array.isArray(v)

const side = (v: Json | undefined) => (typeof v === "number" && v >= 1 && v <= 10_000 ? Math.round(v) : null)

/**
 * Lottie JSON that is safe to play for everyone: no expressions (players run them as code) and nothing loaded from
 * elsewhere (viewers never contact another site), so images must be inside the file.
 */
const lottie = (bytes: Uint8Array) => {
  let root: Json
  try {
    root = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as Json
  } catch {
    return { fault: "This is not a Lottie animation" }
  }
  if (!isObject(root) || !Array.isArray(root["layers"])) return { fault: "This is not a Lottie animation" }
  // A list, not recursion: the nesting is the uploader's to choose.
  const todo: Array<Json> = [root]
  while (todo.length > 0) {
    const v = todo.pop()!
    if (Array.isArray(v)) for (const x of v) todo.push(x)
    else if (isObject(v)) {
      if (typeof v["x"] === "string") return { fault: "Animations with expressions can't be stickers" }
      if (typeof v["fPath"] === "string" && v["fPath"] !== "")
        return { fault: "Animations that load fonts can't be stickers" }
      for (const x of Object.values(v)) todo.push(x)
    }
  }
  for (const asset of Array.isArray(root["assets"]) ? (root["assets"] as ReadonlyArray<Json>) : [])
    if (isObject(asset) && typeof asset["p"] === "string" && !asset["p"].startsWith("data:"))
      return { fault: "An animation's images must be inside its file" }
  return { width: side(root["w"]), height: side(root["h"]) }
}

export type FileCheck =
  | { readonly fault: string }
  | { readonly width: number | null; readonly height: number | null }
  | null

/** Whether the bytes are what `contentType` says. A Lottie's size comes from the file; null: nothing more is known. */
export const checkStickerFile = (contentType: string, bytes: Uint8Array): FileCheck => {
  if (contentType === "application/json") return lottie(bytes)
  const looksRight = SIGNATURES[contentType]
  return looksRight && !looksRight(bytes) ? { fault: `The file is not ${contentType}` } : null
}
