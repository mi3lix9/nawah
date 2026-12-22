import type { TemplatePhoto } from "@nawah/contracts"

// Removes everything from a photo that isn't the picture: where and when it was taken, the camera, comments, previews
// and whatever follows its end. The container is written again from the parts a decoder needs; no pixel changes. Colour
// profiles go too, since they can carry any data. Only a JPEG's orientation is kept, as a number from 1 to 8.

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
const startsWith = (bytes: Uint8Array, signature: ReadonlyArray<number>) => signature.every((b, i) => bytes[i] === b)
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const PNG_CHUNKS = new Set(["IHDR", "PLTE", "tRNS", "gAMA", "cHRM", "sRGB", "IDAT", "IEND"])

const cleanPng = (bytes: Uint8Array): Uint8Array | null => {
  const data = view(bytes)
  const parts = [bytes.subarray(0, 8)]
  let pixels = false
  for (let at = 8; at + 12 <= bytes.length;) {
    const size = data.getUint32(at)
    const end = at + 12 + size
    const type = latin(bytes, at + 4, at + 8)
    if (end > bytes.length || (type === "IHDR") !== (at === 8) || (type === "IHDR" && size !== 13)) return null
    // An upper-case first letter: a decoder can't do without it.
    if (!PNG_CHUNKS.has(type) && !/^[a-z]/.test(type)) return null
    if (PNG_CHUNKS.has(type)) parts.push(bytes.subarray(at, end))
    pixels ||= type === "IDAT"
    if (type === "IEND") return pixels && size === 0 ? concat(parts) : null
    at = end
  }
  return null
}

/** The orientation in a JPEG's EXIF part, or 1: the picture is the right way up. */
const orientation = (segment: Uint8Array): number => {
  if (latin(segment, 0, 6) !== "Exif\0\0" || segment.length < 14) return 1
  const tiff = segment.subarray(6)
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
/** An EXIF part that says nothing but the orientation. */
const orientationSegment = (value: number) => {
  const entry = `\x01\x12\0\x03\0\0\0\x01\0${String.fromCharCode(value)}\0\0`
  const segment = `\xff\xe1\0\x22Exif\0\0MM\0\x2a\0\0\0\x08\0\x01${entry}\0\0\0\0`
  return Uint8Array.from(segment, (c) => c.charCodeAt(0))
}

const isFrame = (marker: number) => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
/** Huffman and quantization tables, arithmetic conditioning, the restart interval and the start of a scan. */
const isJpegTable = (marker: number) => [0xc4, 0xcc, 0xda, 0xdb, 0xdd].includes(marker)

const cleanJpeg = (bytes: Uint8Array): Uint8Array | null => {
  const parts: Array<Uint8Array> = []
  let turned = 1
  let frame = false
  let scan = false
  let at = 2
  while (at + 2 <= bytes.length) {
    if (bytes[at] !== 0xff) return null
    const marker = bytes[at + 1]!
    if (marker === 0xff) {
      at++
      continue
    }
    if (marker === 0xd9) {
      if (!frame || !scan) return null
      const head = turned === 1 ? [] : [orientationSegment(turned)]
      return concat([bytes.subarray(0, 2), ...head, ...parts, new Uint8Array([0xff, 0xd9])])
    }
    const size = at + 4 <= bytes.length ? bytes[at + 2]! * 256 + bytes[at + 3]! : 0
    let end = at + 2 + size
    if (size < 2 || end > bytes.length) return null
    const body = bytes.subarray(at + 4, end)
    const isApp = marker >= 0xe0 && marker <= 0xef
    if (marker === 0xda) {
      // The pixels: they end at a marker that is neither an escaped 0xFF nor a restart.
      while (end + 1 < bytes.length) {
        const after = bytes[end + 1]!
        if (bytes[end] === 0xff && after !== 0 && after !== 0xff && !(after >= 0xd0 && after <= 0xd7)) break
        end++
      }
      scan = true
    }
    frame ||= isFrame(marker)
    if (isFrame(marker) || isJpegTable(marker)) parts.push(bytes.subarray(at, end))
    // Adobe's part says how colours are stored: without it some pictures are shown in false colours.
    else if (marker === 0xee && size === 14 && latin(body, 0, 5) === "Adobe") parts.push(bytes.subarray(at, end))
    else if (marker === 0xe1) turned = Math.max(turned, orientation(body))
    else if (!isApp && marker !== 0xfe && marker !== 0xdc) return null
    at = end
  }
  return null
}

const cleanWebp = (bytes: Uint8Array): Uint8Array | null => {
  const data = view(bytes)
  const parts: Array<Uint8Array> = []
  let pixels = 0
  for (let at = 12; at + 8 <= bytes.length;) {
    const type = latin(bytes, at, at + 4)
    const size = data.getUint32(at + 4, true)
    const end = at + 8 + size + (size % 2)
    if (at + 8 + size > bytes.length || type === "ANIM" || type === "ANMF") return null
    // An odd part is followed by a zero, which some writers forget at the end.
    const part = new Uint8Array(8 + size + (size % 2))
    part.set(bytes.subarray(at, at + 8 + size))
    if (type === "VP8X") {
      if (size !== 10 || parts.length > 0) return null
      // Of what the picture has, only transparency is left; the rest of the first four bytes is reserved.
      part.set([part[8]! & 0x10, 0, 0, 0], 8)
      parts.push(part)
    } else if (type === "ALPH" || type === "VP8 " || type === "VP8L") {
      parts.push(part)
      if (type !== "ALPH") pixels++
    }
    at = end
  }
  if (pixels !== 1) return null
  const head = new Uint8Array(12)
  head.set(bytes.subarray(0, 12))
  view(head).setUint32(4, 4 + parts.reduce((size, part) => size + part.length, 0), true)
  return concat([head, ...parts])
}

/** The photo without its metadata, or null when it isn't a still PNG, JPEG or WebP picture this can take apart. */
export const cleanPhoto = (bytes: Uint8Array): CleanPhoto | null => {
  const clean = (mediaType: CleanPhoto["mediaType"], cleaned: Uint8Array | null) =>
    cleaned === null ? null : { mediaType, bytes: cleaned }
  if (startsWith(bytes, PNG)) return clean("image/png", cleanPng(bytes))
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return clean("image/jpeg", cleanJpeg(bytes))
  if (bytes.length >= 12 && latin(bytes, 0, 4) === "RIFF" && latin(bytes, 8, 12) === "WEBP")
    return clean("image/webp", cleanWebp(bytes))
  return null
}
