// What the web's and the phones' converters share.
import { lottieSize } from "@nawah/client"
import { MAX_STICKER_BYTES } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { MAX_CLIP_MS } from "./source.ts"

/** A square of the picture, in its own pixels. */
export interface Crop {
  readonly x: number
  readonly y: number
  readonly size: number
}

/** A file, looked at: what the editor can do with it. */
export interface Inspected {
  readonly uri: string
  readonly type: string
  readonly kind: "image" | "animated" | "video" | "lottie"
  readonly width: number
  readonly height: number
  /** A video's or animation's length. */
  readonly ms: number
}

export interface Prepared {
  readonly blob: Blob
  readonly width: number
  readonly height: number
}

/** A sticker is drawn at 168 px at most: 512 is sharp on every screen. */
export const STICKER_PX = 512

export const baseType = (type: string) => type.split(";")[0]!.trim().toLowerCase()

/** A picture's bytes: still, moving, or a Lottie file. Shared with the web. */
export const readFile = async (uri: string) => {
  const res = await fetch(uri)
  return new Uint8Array(await res.arrayBuffer())
}

export const lottieOf = (bytes: Uint8Array) => lottieSize(new TextDecoder().decode(bytes))

export const checkSize = (blob: Blob) => {
  if (blob.size > MAX_STICKER_BYTES) throw new Error(t("stickers.tooBig"))
  return blob
}

export interface Sound {
  readonly blob: Blob
  readonly ms: number
  /** Only its first 5 s were kept: the editor says so, and plays `uri`, what is left. */
  readonly cut?: { readonly uri: string }
}

/** How much of a video is kept. */
export const clipMs = (f: Inspected) => Math.min(MAX_CLIP_MS, f.ms)
