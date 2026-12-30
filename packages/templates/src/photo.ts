import type { TemplatePhoto } from "@nawah/contracts"

// Removes everything from a photo that isn't the picture: where and when it was taken, the camera, comments, previews
// and whatever follows its end. The container is written again from the parts a decoder needs; no pixel changes. Colour
// profiles go too, since they can carry any data. Only a JPEG's orientation is kept, as a number from 1 to 8.
//
// That is for a Bot template's photo, which strangers get. A photo someone sends (`keep: "look"`) must look as it did:
// its colour profile, animation and orientation stay, and one that is broken or cut off is cleaned as far as it goes.

/** What is left: the pixels alone, or everything that decides how the picture looks. */
export type Keep = "pixels" | "look"

export interface CleanPhoto {
  readonly mediaType: TemplatePhoto["mediaType"]
  readonly bytes: Uint8Array
}

const concat = (parts: ReadonlyArray<Uint8Array>): Uint8Array => {
  const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}
const latin = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0))
const startsWith = (bytes: Uint8Array, signature: ReadonlyArray<number>) => signature.every((b, i) => bytes[i] === b)
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const PNG_CHUNKS = new Set(["IHDR", "PLTE", "tRNS", "gAMA", "cHRM", "sRGB", "IDAT", "IEND"])
/** Colour profiles, how deep and how bright the colours are, the shape of a pixel, and the frames of an animation. */
const PNG_LOOK = new Set(["iCCP", "cICP", "mDCV", "cLLI", "sBIT", "pHYs", "acTL", "fcTL", "fdAT"])

const crc32 = (bytes: Uint8Array) => {
  let crc = ~0
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return ~crc >>> 0
}
const pngChunk = (type: string, body: Uint8Array) => {
  const chunk = concat([new Uint8Array(4), ascii(type), body, new Uint8Array(4)])
  view(chunk).setUint32(0, body.length)
  view(chunk).setUint32(chunk.length - 4, crc32(chunk.subarray(4, -4)))
  return chunk
}

const cleanPng = (bytes: Uint8Array, keep: Keep): Uint8Array | null => {
  const look = keep === "look"
  const data = view(bytes)
  let turned = 1
  /** The orientation belongs before the pixels: right after the first chunk, `IHDR`. */
  const whole = () =>
    concat(turned === 1 ? parts : [...parts.slice(0, 2), pngChunk("eXIf", orientationTiff(turned)), ...parts.slice(2)])
  const parts = [bytes.subarray(0, 8)]
  let pixels = false
  for (let at = 8; at + 12 <= bytes.length;) {
    const size = data.getUint32(at)
    const end = at + 12 + size
    const type = latin(bytes, at + 4, at + 8)
    // Cut off in the middle of the pixels: what is there still shows.
    if (look && end > bytes.length && type === "IDAT" && at > 8) {
      parts.push(bytes.subarray(at))
      return whole()
    }
    if (end > bytes.length || (type === "IHDR") !== (at === 8) || (type === "IHDR" && size !== 13)) return null
    // An upper-case first letter: a decoder can't do without it.
    if (!PNG_CHUNKS.has(type) && !/^[a-z]/.test(type)) return null
    if (PNG_CHUNKS.has(type) || (look && PNG_LOOK.has(type))) parts.push(bytes.subarray(at, end))
    if (look && type === "eXIf") turned = Math.max(turned, tiffOrientation(bytes.subarray(at + 8, at + 8 + size)))
    pixels ||= type === "IDAT"
    if (type === "IEND") return pixels && size === 0 ? whole() : null
    at = end
  }
  return look && pixels ? whole() : null
}

const EXIF = "Exif\0\0"
/** The orientation in a JPEG's EXIF part, or 1: the picture is the right way up. */
const orientation = (segment: Uint8Array): number =>
  latin(segment, 0, 6) === EXIF ? tiffOrientation(segment.subarray(6)) : 1
/** The same of EXIF itself, as a PNG and a WebP carry it. */
const tiffOrientation = (tiff: Uint8Array): number => {
  if (tiff.length < 8) return 1
  const data = view(tiff)
  const little = latin(tiff, 0, 2) === "II"
  const table = data.getUint32(4, little)
  if (table + 2 > tiff.length) return 1
  const count = data.getUint16(table, little)
  for (let i = 0, at = table + 2; i < count && at + 12 <= tiff.length; i++, at += 12)
    if (data.getUint16(at, little) === 0x0112) {
      const value = data.getUint16(at + 8, little)
      return value >= 1 && value <= 8 ? value : 1
    }
  return 1
}
/** EXIF that says nothing but the orientation. */
const orientationTiff = (value: number) =>
  ascii(`MM\0\x2a\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0${String.fromCharCode(value)}\0\0\0\0\0\0`)
const orientationSegment = (value: number) => concat([ascii(`\xff\xe1\0\x22${EXIF}`), orientationTiff(value)])

const isFrame = (marker: number) => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
/** Huffman and quantization tables, arithmetic conditioning, the restart interval and the start of a scan. */
const isJpegTable = (marker: number) => [0xc4, 0xcc, 0xda, 0xdb, 0xdd].includes(marker)

/** Marker, length and body say how the colours are to be read; a JFIF part only while it holds no small preview. */
const isJpegLook = (marker: number, body: Uint8Array) =>
  (marker === 0xe0 && latin(body, 0, 5) === "JFIF\0" && body.length === 14) ||
  (marker === 0xe2 && latin(body, 0, 12) === "ICC_PROFILE\0")

const cleanJpeg = (bytes: Uint8Array, keep: Keep): Uint8Array | null => {
  const look = keep === "look"
  const parts: Array<Uint8Array> = []
  let turned = 1
  let frame = false
  let scan = false
  let at = 2
  const whole = (end: ReadonlyArray<number>) => {
    // JFIF asks to be first.
    const first = latin(parts[0] ?? new Uint8Array(), 4, 8) === "JFIF" ? 1 : 0
    const head = turned === 1 ? [] : [orientationSegment(turned)]
    return concat([bytes.subarray(0, 2), ...parts.slice(0, first), ...head, ...parts.slice(first), new Uint8Array(end)])
  }
  while (at + 2 <= bytes.length) {
    if (bytes[at] !== 0xff) {
      if (!look) return null
      // Decoders skip stray bytes between two parts.
      at = bytes.indexOf(0xff, at)
      if (at === -1) break
      continue
    }
    const marker = bytes[at + 1]!
    if (marker === 0xff) {
      at++
      continue
    }
    if (look && (marker <= 0x01 || (marker >= 0xd0 && marker <= 0xd7))) {
      // Stray too: no part starts so.
      at += 2
      continue
    }
    if (marker === 0xd9) {
      return frame && scan ? whole([0xff, 0xd9]) : null
    }
    const size = at + 4 <= bytes.length ? bytes[at + 2]! * 256 + bytes[at + 3]! : 0
    let end = at + 2 + size
    if (size < 2 || end > bytes.length) {
      if (look) break
      return null
    }
    const body = bytes.subarray(at + 4, end)
    const isApp = marker >= 0xe0 && marker <= 0xef
    if (marker === 0xda) {
      // The pixels: they end at a marker that is neither an escaped 0xFF nor a restart.
      for (;;) {
        end = bytes.indexOf(0xff, end)
        const after = bytes[end + 1]
        if (end === -1 || after === undefined) {
          end = bytes.length
          break
        }
        if (after !== 0 && after !== 0xff && !(after >= 0xd0 && after <= 0xd7)) break
        end++
      }
      scan = true
    }
    frame ||= isFrame(marker)
    if (isFrame(marker) || isJpegTable(marker)) parts.push(bytes.subarray(at, end))
    // Adobe's part says how colours are stored: without it some pictures are shown in false colours.
    else if (marker === 0xee && size === 14 && latin(body, 0, 5) === "Adobe") parts.push(bytes.subarray(at, end))
    else if (look && isJpegLook(marker, body)) parts.push(bytes.subarray(at, end))
    else if (marker === 0xe1) turned = Math.max(turned, orientation(body))
    else if (!isApp && marker !== 0xfe) {
      if (look) parts.push(bytes.subarray(at, end))
      else if (marker !== 0xdc) return null
    }
    at = end
  }
  // Cut off: what is there still shows.
  return look && frame && scan ? whole([]) : null
}

const webpChunk = (type: string, body: Uint8Array) => {
  const chunk = concat([ascii(`${type}\0\0\0\0`), body, new Uint8Array(body.length % 2)])
  view(chunk).setUint32(4, body.length, true)
  return chunk
}

const cleanWebp = (bytes: Uint8Array, keep: Keep): Uint8Array | null => {
  const look = keep === "look"
  let turned = 1
  const data = view(bytes)
  const parts: Array<Uint8Array> = []
  let pixels = 0
  let frames = 0
  for (let at = 12; at + 8 <= bytes.length;) {
    const type = latin(bytes, at, at + 4)
    const size = data.getUint32(at + 4, true)
    const end = at + 8 + size + (size % 2)
    if (at + 8 + size > bytes.length || (!look && (type === "ANIM" || type === "ANMF"))) return null
    // An odd part is followed by a zero, which some writers forget at the end.
    const part = new Uint8Array(8 + size + (size % 2))
    part.set(bytes.subarray(at, at + 8 + size))
    if (type === "VP8X") {
      if (size !== 10 || parts.length > 0) return null
      // Of what the picture has, only transparency is left, and for its look the colour profile and the animation; the
      // rest of the first four bytes is reserved.
      part.set([part[8]! & (look ? 0x32 : 0x10), 0, 0, 0], 8)
      parts.push(part)
    } else if (type === "ALPH" || type === "VP8 " || type === "VP8L") {
      parts.push(part)
      if (type !== "ALPH") pixels++
    } else if (look && (type === "ICCP" || type === "ANIM" || type === "ANMF")) {
      parts.push(part)
      if (type === "ANMF") frames++
    } else if (look && type === "EXIF") {
      const exif = bytes.subarray(at + 8, at + 8 + size)
      turned = Math.max(turned, latin(exif, 0, 6) === EXIF ? orientation(exif) : tiffOrientation(exif))
    }
    at = end
  }
  if (frames > 0 ? pixels !== 0 : pixels !== 1) return null
  const [first] = parts
  if (turned !== 1 && latin(first!, 0, 4) === "VP8X") {
    first![8] = first![8]! | 0x08
    parts.push(webpChunk("EXIF", orientationTiff(turned)))
  }
  const head = new Uint8Array(12)
  head.set(bytes.subarray(0, 12))
  view(head).setUint32(4, 4 + parts.reduce((size, part) => size + part.length, 0), true)
  return concat([head, ...parts])
}

/**
 * The photo without its metadata, or null when it isn't a PNG, JPEG or WebP picture this can take apart (`pixels`: a
 * still and whole one). Never throws.
 */
export const cleanPhoto = (bytes: Uint8Array, keep: Keep = "pixels"): CleanPhoto | null => {
  const clean = (mediaType: CleanPhoto["mediaType"], cleaned: Uint8Array | null) =>
    cleaned === null ? null : { mediaType, bytes: cleaned }
  if (startsWith(bytes, PNG)) return clean("image/png", cleanPng(bytes, keep))
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return clean("image/jpeg", cleanJpeg(bytes, keep))
  if (bytes.length >= 12 && latin(bytes, 0, 4) === "RIFF" && latin(bytes, 8, 12) === "WEBP")
    return clean("image/webp", cleanWebp(bytes, keep))
  return null
}
