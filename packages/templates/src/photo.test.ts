import { describe, expect, it } from "@effect/vitest"
import { cleanPhoto } from "./photo.ts"

// Real 8×6 pictures; the metadata is put in by the tests.
const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"))
const JPEG = bytes(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wgARCAAGAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAVAQEBAAAAAAAAAAAAAAAAAAADBv/aAAwDAQACEAMQAAABnhRN/8QAFhAAAwAAAAAAAAAAAAAAAAAAAAET/9oACAEBAAEFAqM//8QAFxEAAwEAAAAAAAAAAAAAAAAAAAMUUv/aAAgBAwEBPwGp2j//xAAXEQADAQAAAAAAAAAAAAAAAAAAAxRS/9oACAECAQE/AY0ZP//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEABj8Cf//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAT8hX//aAAwDAQACAAMAAAAQ9//EABURAQEAAAAAAAAAAAAAAAAAAABh/9oACAEDAQE/ELn/xAAVEQEBAAAAAAAAAAAAAAAAAAAAYf/aAAgBAgEBPxCN/8QAFRABAQAAAAAAAAAAAAAAAAAAAHH/2gAIAQEAAT8Qs//Z",
)
const PNG = bytes(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGEAIAAAAh95TvAAAAH0lEQVQY02P8/5+BJMBy9iwDg7HxkNbAyMDAwECKxwH0ngwPjLh/KwAAAABJRU5ErkJggg==",
)
const WEBP = bytes(
  "UklGRo4AAABXRUJQVlA4WAoAAAAQAAAABwAABQAAQUxQSCUAAAABLyAQSLFNaxwRMWFAyEaSTuEUXuEVXuH9tToR/Y+PV93qYKsBAFZQOCBCAAAAsAIAnQEqCAAGAALATCWoAnRrgP4Bcf92AAwKb25AAP7sGH6REGAesL8xL1+ez1//fJ1J//JaqO7//lgPFs8TlAAA",
)
const ANIMATED = bytes(
  "UklGRsAAAABXRUJQVlA4WAoAAAACAAAABwAABQAAQU5JTQYAAAD/////AABBTk1GSAAAAAAAAAAAAAcAAAUAAGQAAAJWUDggMAAAANABAJ0BKggABgACADQloAJ0ugH4AAOwAP7wxAv/ILlhdcjX/yA/5Af8gP/48gAAAEFOTUZEAAAAAAAAAAAABwAABQAAZAAAAFZQOCAsAAAAlAEAnQEqCAAGAAAANCWgAnS6AAOYAP75k2//kB//kB//kB//ID/iF3sgMAA=",
)

const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0))
const insert = (into: Uint8Array, at: number, part: ReadonlyArray<number>) =>
  new Uint8Array([...into.subarray(0, at), ...part, ...into.subarray(at)])
const text = (b: Uint8Array | undefined) => Buffer.from(b ?? []).toString("latin1")

const segment = (marker: number, body: ReadonlyArray<number>) => [
  0xff,
  marker,
  (body.length + 2) >> 8,
  (body.length + 2) & 255,
  ...body,
]
const exif = (orientation: number) =>
  ascii(
    "Exif\0\0II\x2a\0\x08\0\0\0\x02\0" +
      "\x0f\x01\x02\0\x09\0\0\0\x26\0\0\0" +
      `\x12\x01\x03\0\x01\0\0\0${String.fromCharCode(orientation)}\0\0\0` +
      "\0\0\0\0SecretCam",
  )
const pngChunk = (type: string, body: string) => [0, 0, 0, body.length, ...ascii(type), ...ascii(body), 0, 0, 0, 0]
const webpChunk = (type: string, body: string) => [
  ...ascii(`${type}${String.fromCharCode(body.length)}\0\0\0${body}`),
  ...(body.length % 2 === 1 ? [0] : []),
]

describe("cleanPhoto", () => {
  const clean = { jpeg: cleanPhoto(JPEG)!, png: cleanPhoto(PNG)!, webp: cleanPhoto(WEBP)! }

  it("knows the three formats, and changes nothing the second time", () => {
    expect(clean.jpeg.mediaType).toBe("image/jpeg")
    expect(clean.png).toEqual({ mediaType: "image/png", bytes: PNG })
    expect(clean.webp).toEqual({ mediaType: "image/webp", bytes: WEBP })
    expect(cleanPhoto(clean.jpeg.bytes)).toEqual(clean.jpeg)
  })

  it("removes everything but the picture from a JPEG, and keeps which way is up", () => {
    const secret = [
      ...segment(0xe1, exif(6)),
      ...segment(0xe1, ascii("http://ns.adobe.com/xap/1.0/\0SecretCam")),
      ...segment(0xe2, ascii("MPF\0SecretCam")),
      ...segment(0xfe, ascii("SecretCam")),
    ]
    const cleaned = cleanPhoto(new Uint8Array([...insert(JPEG, 2, secret), ...ascii("SecretCam after the end")]))!
    expect(text(cleaned.bytes)).not.toContain("Secret")
    // The orientation adds one part of 36 bytes.
    expect(cleaned.bytes.length).toBe(clean.jpeg.bytes.length + 36)
    expect(cleaned.bytes[2 + 10 + 18 + 1]).toBe(6)
    expect(cleanPhoto(cleaned.bytes)).toEqual(cleaned)
    const upright = cleanPhoto(insert(JPEG, 2, segment(0xe1, exif(1))))
    expect(upright).toEqual(clean.jpeg)
  })

  it("removes text, EXIF and what follows the end from a PNG", () => {
    const secret = [
      ...pngChunk("tEXt", "SecretCam"),
      ...pngChunk("eXIf", "SecretCam"),
      ...pngChunk("iCCP", "SecretCam"),
    ]
    expect(cleanPhoto(new Uint8Array([...insert(PNG, 33, secret), ...ascii("SecretCam")]))).toEqual(clean.png)
  })

  it("removes EXIF and XMP from a WebP, and their flags", () => {
    const dirty = new Uint8Array([...WEBP, ...webpChunk("EXIF", "SecretCam"), ...webpChunk("XMP ", "SecretCam")])
    new DataView(dirty.buffer).setUint32(4, dirty.length - 8, true)
    dirty[20] = dirty[20]! | 0x0c
    expect(cleanPhoto(dirty)).toEqual(clean.webp)
  })

  it("refuses what it can't take apart, without throwing", () => {
    expect(cleanPhoto(ANIMATED)).toBeNull()
    for (const photo of [JPEG, PNG, WEBP]) {
      for (let length = 0; length < photo.length; length++) expect(cleanPhoto(photo.subarray(0, length))).toBeNull()
      // Whatever one wrong byte does, the answer is a picture that is clean, or none.
      for (let i = 0; i < photo.length; i++) {
        const broken = photo.slice()
        broken[i] = broken[i]! ^ 0xff
        const cleaned = cleanPhoto(broken)
        if (cleaned !== null) expect(cleanPhoto(cleaned.bytes)).toEqual(cleaned)
      }
    }
    expect(cleanPhoto(new TextEncoder().encode("<svg/>"))).toBeNull()
  })
})
