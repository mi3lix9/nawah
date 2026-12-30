import { describe, expect, it } from "@effect/vitest"
import { cleanVideo } from "./cleanVideo.ts"

const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0))
const u32 = (...values: ReadonlyArray<number>) =>
  values.flatMap((v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255])
type Bytes = ReadonlyArray<number>
const box = (type: string, ...body: ReadonlyArray<Bytes>): Bytes => {
  const all = body.flat()
  return [...u32(all.length + 8), ...ascii(type), ...all]
}
const text = (bytes: Uint8Array | null) => Buffer.from(bytes ?? []).toString("latin1")
const MADE = [0xd1, 0xd2, 0xd3, 0xd4]

const hdlr = (handler: string) => box("hdlr", u32(0, 0), ascii(handler), u32(0, 0, 0))
/** A track whose one chunk of two samples lies at `at`. */
const trak = (handler: string, at: number, sizes: readonly [number, number], ...extra: ReadonlyArray<Bytes>) =>
  box(
    "trak",
    box("tkhd", u32(0), MADE, MADE, u32(1)),
    box(
      "mdia",
      box("mdhd", u32(0), MADE, MADE, u32(1000)),
      hdlr(handler),
      box(
        "minf",
        box("stbl", box("stsz", u32(0, 0, 2, ...sizes)), box("stsc", u32(0, 1, 1, 2, 1)), box("stco", u32(0, 1, at))),
      ),
    ),
    ...extra,
  )
const FTYP = box("ftyp", ascii("isom"), u32(0))
const PICTURE = "picturepicture"
const TRACE = "24.71,46.67"
/** Picture, then the GPS trace, then the header. */
const film = (...extra: ReadonlyArray<Bytes>) => {
  const at = FTYP.length + 8
  return new Uint8Array([
    ...FTYP,
    ...box("mdat", ascii(PICTURE + TRACE)),
    ...box(
      "moov",
      box("mvhd", u32(0), MADE, MADE, u32(1000)),
      trak("vide", at, [7, 7], box("udta", ascii("SecretName"))),
      trak("meta", at + PICTURE.length, [5, 6]),
      box("udta", box("\xa9xyz", ascii("+24.7136+046.6753/ Secret"))),
      box("meta", ascii("com.apple.quicktime.location.ISO6709 Secret")),
      ...extra,
    ),
    ...box("uuid", ascii("SecretSecretSecret")),
  ])
}

describe("cleanVideo", () => {
  it("removes the place, the camera, the times and a GPS trace; the picture stays where it was", () => {
    const dirty = film()
    const clean = cleanVideo(dirty)
    expect(clean!.length).toBe(dirty.length)
    for (const secret of ["Secret", "24.7", "xyz", "udta", "uuid", "\xd1"]) expect(text(clean)).not.toContain(secret)
    expect(text(clean).indexOf(PICTURE)).toBe(FTYP.length + 8)
    // One track is left, and it still points at its picture.
    expect(text(clean).split("trak").length - 1).toBe(1)
    expect(text(clean)).toContain("vide")
    // The copy changed, not what was given; a second time changes nothing.
    expect(text(dirty)).toContain("Secret")
    expect(cleanVideo(clean!)).toEqual(clean)
  })

  it("keeps a fragmented file's tracks, whose parts name them", () => {
    const clean = cleanVideo(film(box("mvex", u32(0))))
    expect(text(clean).split("trak").length - 1).toBe(2)
    expect(text(clean)).not.toContain("Secret")
  })

  it("null for what it can't take apart, and never throws or hangs, wherever the file is cut or broken", () => {
    expect(cleanVideo(new Uint8Array([1, 2, 3, 4]))).toBeNull()
    expect(cleanVideo(new Uint8Array(ascii("not a video at all, just text")))).toBeNull()
    expect(cleanVideo(new Uint8Array([...FTYP, ...box("moov", box("cmov", u32(1)))]))).toBeNull()
    const whole = film()
    for (let length = 0; length < whole.length; length++) cleanVideo(whole.subarray(0, length))
    for (let i = 0; i < whole.length; i++) {
      const broken = whole.slice()
      broken[i] = broken[i]! ^ 0xff
      const clean = cleanVideo(broken)
      if (clean) expect(clean.length).toBe(whole.length)
    }
  })

  it("a track that claims more than the file holds costs no more than the file", () => {
    const many = 200_000
    const stbl = box(
      "stbl",
      box("stsz", u32(0, 0xffffffff, 1)),
      box("stsc", u32(0, 1, 1, 0xffffffff, 1)),
      new Uint8Array([...u32(many * 4 + 16), ...ascii("stco"), ...u32(0, many)]) as unknown as Bytes,
    )
    const head = [...box("moov", box("trak", box("mdia", hdlr("meta"), box("minf", stbl))))]
    const started = performance.now()
    cleanVideo(new Uint8Array([...head, ...new Uint8Array(many * 4)]))
    expect(performance.now() - started).toBeLessThan(2_000)
  })
})
