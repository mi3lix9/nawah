// Turning a picked file into a sticker's file in the browser: a still picture is cropped on a canvas, a video is played
// through one and recorded again (square, silent, up to 3 s), an animated picture and a Lottie file stay as they are.
import { animationMs } from "@nawah/client"
import { MAX_STICKER_BYTES, MAX_STICKER_SOUND_BYTES, MAX_STICKER_SOUND_MS, STICKER_SOUND_TYPES } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import {
  baseType,
  checkSize,
  clipMs,
  type Crop,
  type Inspected,
  lottieOf,
  type Prepared,
  readFile,
  type Sound,
  STICKER_PX,
} from "./convertShared.ts"
import { MAX_CLIP_MS } from "./source.ts"

/** The recorder's format here: WebM, or MP4 in Safari; null when the browser can't record a canvas. */
const videoType = () =>
  typeof MediaRecorder === "undefined" || !("captureStream" in HTMLCanvasElement.prototype)
    ? null
    : (["video/webm;codecs=vp9", "video/webm", "video/mp4"].find((x) => MediaRecorder.isTypeSupported(x)) ?? null)

export const canEditVideo = videoType() !== null

const loadImage = (uri: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(t("stickers.badFile")))
    img.src = uri
  })

const once = (v: HTMLVideoElement, event: string) =>
  new Promise<void>((resolve, reject) => {
    v.addEventListener(event, () => resolve(), { once: true })
    v.addEventListener("error", () => reject(new Error(t("stickers.badFile"))), { once: true })
  })

const openVideo = async (uri: string) => {
  const v = document.createElement("video")
  v.muted = true
  v.playsInline = true
  v.preload = "auto"
  v.src = uri
  await once(v, "loadeddata")
  // A recording made by a browser can say Infinity until it is read to its end.
  if (!Number.isFinite(v.duration)) {
    const known = once(v, "durationchange")
    v.currentTime = 1e6
    await known
    v.currentTime = 0
    await once(v, "seeked")
  }
  return v
}

export const inspect = async (uri: string, type: string): Promise<Inspected> => {
  const bytes = await readFile(uri).catch(() => {
    throw new Error(t("stickers.badFile"))
  })
  const base = baseType(type)
  // Read once: the crop and the preview then work on a local copy, whatever server it came from.
  const local = URL.createObjectURL(new Blob([bytes], { type: base }))
  if (base === "application/json") {
    const size = lottieOf(bytes)
    if (!size) throw new Error(t("stickers.badFile"))
    return { uri: local, type: base, kind: "lottie", ...size, ms: 0 }
  }
  if (base.startsWith("video/")) {
    const v = await openVideo(local)
    return {
      uri: local,
      type: base,
      kind: "video",
      width: v.videoWidth,
      height: v.videoHeight,
      ms: Math.round(v.duration * 1000),
    }
  }
  const img = await loadImage(local)
  const ms = animationMs(bytes)
  return {
    uri: local,
    type: base,
    kind: ms === null ? "image" : "animated",
    // An SVG without a size of its own.
    width: img.naturalWidth || STICKER_PX,
    height: img.naturalHeight || STICKER_PX,
    ms: ms ?? 0,
  }
}

const asIs = async (f: Inspected): Promise<Prepared> => ({
  blob: checkSize(await (await fetch(f.uri)).blob()),
  width: f.width,
  height: f.height,
})

const canvasFor = (f: Inspected, crop: Crop | null) => {
  const from = crop
    ? { x: crop.x, y: crop.y, width: crop.size, height: crop.size }
    : { x: 0, y: 0, width: f.width, height: f.height }
  const k = Math.min(1, STICKER_PX / Math.max(from.width, from.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(2, Math.round(from.width * k))
  canvas.height = Math.max(2, Math.round(from.height * k))
  const ctx = canvas.getContext("2d")!
  const draw = (source: CanvasImageSource) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(source, from.x, from.y, from.width, from.height, 0, 0, canvas.width, canvas.height)
  }
  return { canvas, draw }
}

/** Plays the clip once onto a canvas and records that. Takes as long as the clip. */
const recordClip = async (f: Inspected, crop: Crop | null, start: number): Promise<Prepared> => {
  const type = videoType()
  if (!type) {
    if (f.ms > MAX_CLIP_MS) throw new Error(t("stickers.clipTooLong"))
    return asIs(f)
  }
  const v = await openVideo(f.uri)
  const { canvas, draw } = canvasFor(f, crop)
  if (start > 0) {
    const there = once(v, "seeked")
    v.currentTime = start / 1000
    await there
  }
  draw(v)
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 2_500_000 })
  const parts: Array<Blob> = []
  recorder.addEventListener("dataavailable", (e) => parts.push(e.data))
  const stopped = new Promise<void>((resolve) => recorder.addEventListener("stop", () => resolve(), { once: true }))
  const end = (start + clipMs({ ...f, ms: f.ms - start })) / 1000
  recorder.start()
  await v.play()
  await new Promise<void>((resolve) => {
    // By the clock too: a hidden tab draws no frames.
    const limit = setTimeout(resolve, MAX_CLIP_MS + 1500)
    const step = () => {
      draw(v)
      if (v.ended || v.currentTime >= end) {
        clearTimeout(limit)
        resolve()
      } else requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  })
  v.pause()
  recorder.stop()
  await stopped
  const blob = new Blob(parts, { type: baseType(type) })
  return { blob: checkSize(blob), width: canvas.width, height: canvas.height }
}

/** The sticker's file. `crop` null keeps the whole picture; an animated one is never cropped, as that would stop it. */
export const prepare = async (f: Inspected, crop: Crop | null, start: number): Promise<Prepared> => {
  if (f.kind === "video") return recordClip(f, crop, start)
  if (f.kind !== "image") return asIs(f)
  const { canvas, draw } = canvasFor(f, crop)
  draw(await loadImage(f.uri))
  // WebP keeps transparency and is small; Safari answers PNG instead.
  for (const quality of [0.92, 0.8, 0.6]) {
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/webp", quality))
    if (blob && blob.size <= MAX_STICKER_BYTES) return { blob, width: canvas.width, height: canvas.height }
  }
  throw new Error(t("stickers.tooBig"))
}

/** 16-bit mono WAV of the samples. */
const wav = (samples: Float32Array, rate: number): Blob => {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  text(0, "RIFF")
  v.setUint32(4, 36 + samples.length * 2, true)
  text(8, "WAVEfmt ")
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  text(36, "data")
  v.setUint32(40, samples.length * 2, true)
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true))
  return new Blob([v.buffer as ArrayBuffer], { type: "audio/wav" })
}

/** A sound file for a sticker: as it is when it fits, else its first 5 s as WAV. */
export const prepareSound = async (uri: string, type: string): Promise<Sound> => {
  const blob = await (await fetch(uri)).blob()
  // 5 s at this rate is 441 KB, inside the limit.
  const ctx = new AudioContext({ sampleRate: 44_100 })
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer()).catch(() => {
      throw new Error(t("stickers.badSound"))
    })
    const ms = Math.round(audio.duration * 1000)
    const base = baseType(type || blob.type)
    if (ms <= MAX_STICKER_SOUND_MS && blob.size <= MAX_STICKER_SOUND_BYTES && STICKER_SOUND_TYPES.includes(base))
      return { blob: new Blob([blob], { type: base }), ms }
    const samples = audio.getChannelData(0).subarray(0, (44_100 * MAX_STICKER_SOUND_MS) / 1000)
    const kept = wav(samples, 44_100)
    return {
      blob: kept,
      ms: Math.min(ms, MAX_STICKER_SOUND_MS),
      ...(ms > MAX_STICKER_SOUND_MS ? { cut: { uri: URL.createObjectURL(kept) } } : {}),
    }
  } finally {
    void ctx.close()
  }
}
