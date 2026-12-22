// Turning a picked file into a sticker's file on Android and iOS. Pictures are cropped by the platform; a video or an
// animated picture goes up as it is, if it fits (One has no video encoder). The web: convert.web.ts.
import { animationMs } from "@nawah/client"
import { MAX_STICKER_SOUND_BYTES, MAX_STICKER_SOUND_MS } from "@nawah/contracts"
import { One } from "one"
import { t } from "../../i18n.ts"
import {
  baseType,
  checkSize,
  type Crop,
  type Inspected,
  lottieOf,
  type Prepared,
  readFile,
  type Sound,
  STICKER_PX,
} from "./convertShared.ts"

/** Whether a video can be cropped and trimmed here. */
export const canEditVideo = false

const { File, Paths } = One.FileSystem

/** The platform's image tools take a local file. */
const localFile = async (uri: string, bytes: Uint8Array) => {
  if (uri.startsWith("file:") || uri.startsWith("content:")) return uri
  const file = new File(Paths.cache, `sticker-${Date.now()}`)
  await file.write(bytes)
  return file.uri
}

export const inspect = async (uri: string, type: string): Promise<Inspected> => {
  const bytes = await readFile(uri)
  const base = baseType(type)
  if (base === "application/json") {
    const size = lottieOf(bytes)
    if (!size) throw new Error(t("stickers.badFile"))
    return { uri, type: base, kind: "lottie", ...size, ms: 0 }
  }
  if (base.startsWith("video/")) return { uri, type: base, kind: "video", width: 0, height: 0, ms: 0 }
  const local = await localFile(uri, bytes)
  const ms = animationMs(bytes)
  const probe = await One.ImageManipulator.transform(local, { format: "jpeg", quality: 0.1 }).catch(() => {
    throw new Error(t("stickers.badFile"))
  })
  return {
    uri: local,
    type: base,
    kind: ms === null ? "image" : "animated",
    width: probe.width,
    height: probe.height,
    ms: ms ?? 0,
  }
}

const asIs = async (f: Inspected): Promise<Prepared> => {
  const blob = await (await fetch(f.uri)).blob()
  return { blob: checkSize(new Blob([blob], { type: f.type })), width: f.width, height: f.height }
}

/** The sticker's file: the crop of a still picture (null: the whole of it), anything else as it is. */
export const prepare = async (f: Inspected, crop: Crop | null, _start: number): Promise<Prepared> => {
  if (f.kind !== "image") return asIs(f)
  const longest = crop ? crop.size : Math.max(f.width, f.height)
  const k = Math.min(1, STICKER_PX / longest)
  const out = await One.ImageManipulator.transform(f.uri, {
    ...(crop ? { crop: { x: crop.x, y: crop.y, width: crop.size, height: crop.size } } : {}),
    resize: { width: Math.round((crop?.size ?? f.width) * k), height: Math.round((crop?.size ?? f.height) * k) },
    format: "webp",
    quality: 0.9,
  })
  const blob = await (await fetch(out.uri)).blob()
  return { blob: checkSize(new Blob([blob], { type: "image/webp" })), width: out.width, height: out.height }
}

/** A sound's length: a player reads it from the file. */
const soundMs = async (uri: string): Promise<number> => {
  const player = One.Audio.createPlayer(uri)
  try {
    for (let i = 0; i < 20; i++) {
      if (player.duration > 0) return Math.round(player.duration * 1000)
      await new Promise<void>((next) => setTimeout(next, 100))
    }
    return 0
  } finally {
    player.remove()
  }
}

/** A sound file for a sticker, refused past 5 s (the web cuts it instead). */
export const prepareSound = async (uri: string, type: string): Promise<Sound> => {
  const ms = await soundMs(uri)
  const blob = await (await fetch(uri)).blob()
  if (ms === 0) throw new Error(t("stickers.badSound"))
  if (ms > MAX_STICKER_SOUND_MS || blob.size > MAX_STICKER_SOUND_BYTES) throw new Error(t("stickers.soundTooLong"))
  return { blob: new Blob([blob], { type: baseType(type) }), ms }
}
