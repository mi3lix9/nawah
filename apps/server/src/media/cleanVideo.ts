// Takes out of an MP4, MOV or 3GP what isn't picture or sound: where and when it was filmed, the camera, titles, and
// the timed metadata tracks some cameras write a GPS trace into. Everything is overwritten where it stands, a box
// becoming an empty `free` one of the same size, so no offset changes and nothing is encoded again.

interface Box {
  readonly type: string
  readonly start: number
  readonly body: number
  readonly end: number
}

/** Holds nothing a player needs, directly in the file, in `moov` or in a track. `free` and `skip` may hide leftovers. */
const EXTRAS = new Set(["udta", "meta", "uuid", "free", "skip"])

/** The video without its metadata (a copy), or null when it isn't one this can take apart. Never throws. */
export const cleanVideo = (bytes: Uint8Array): Uint8Array | null => {
  try {
    return clean(bytes.slice())
  } catch {
    // A box that ends before what it must hold.
    return null
  }
}

const clean = (file: Uint8Array): Uint8Array | null => {
  const data = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const nameAt = (at: number) => String.fromCharCode(...file.subarray(at, at + 4))

  /** The boxes between two offsets. One that says it goes on past the end is cut there, as in a broken upload. */
  const boxes = (from: number, to: number) => {
    const out: Array<Box> = []
    for (let start = from; start + 8 <= to;) {
      const short = data.getUint32(start)
      const long = short === 1
      const size = long ? Number(data.getBigUint64(start + 8)) : short === 0 ? to - start : short
      const body = start + (long ? 16 : 8)
      if (size < body - start) break
      const end = Math.min(start + size, to)
      out.push({ type: nameAt(start + 4), start, body: Math.min(body, end), end })
      start = end
    }
    return out
  }
  const inside = (box: Box | undefined) => (box ? boxes(box.body, box.end) : [])
  const child = (box: Box | undefined, type: string) => inside(box).find((b) => b.type === type)

  const blank = (box: Box) => {
    for (let i = 0; i < 4; i++) file[box.start + 4 + i] = "free".charCodeAt(i)
    file.fill(0, box.body, box.end)
  }
  /** `mvhd`, `tkhd` and `mdhd` start with when it was made and changed. */
  const forgetTimes = (box: Box | undefined) => {
    if (box) file.fill(0, box.body + 4, Math.min(box.body + 4 + (file[box.body] === 1 ? 16 : 8), box.end))
  }

  /** Overwrites what a track points at. The sizes are the file's word, so in all no more than its own length. */
  let budget = file.length
  const blankSamples = (stbl: Box | undefined) => {
    const [sizes, runs] = [child(stbl, "stsz"), child(stbl, "stsc")]
    const [short, long] = [child(stbl, "stco"), child(stbl, "co64")]
    const chunks = short ?? long
    if (!sizes || !runs || !chunks) return
    const same = data.getUint32(sizes.body + 4)
    const known = Math.min(data.getUint32(sizes.body + 8), Math.floor((sizes.end - sizes.body - 12) / 4))
    const width = short ? 4 : 8
    const count = Math.min(data.getUint32(chunks.body + 4), Math.floor((chunks.end - chunks.body - 8) / width))
    const runCount = Math.min(data.getUint32(runs.body + 4), Math.floor((runs.end - runs.body - 8) / 12))
    for (let chunk = 0, sample = 0, run = 0; chunk < count && budget > 0; chunk++) {
      while (run + 1 < runCount && data.getUint32(runs.body + 8 + (run + 1) * 12) <= chunk + 1) run++
      const samples = runCount === 0 ? 0 : data.getUint32(runs.body + 8 + run * 12 + 4)
      let length = same * samples
      if (same === 0)
        for (const last = Math.min(sample + samples, known); sample < last; sample++)
          length += data.getUint32(sizes.body + 12 + sample * 4)
      const place = chunks.body + 8 + chunk * width
      const from = short ? data.getUint32(place) : Number(data.getBigUint64(place))
      length = Math.min(length, budget)
      file.fill(0, from, from + length)
      budget -= length
    }
  }

  let found = false
  for (const top of boxes(0, file.length)) {
    if (EXTRAS.has(top.type)) blank(top)
    if (top.type !== "moov") continue
    const parts = inside(top)
    // A compressed header (old QuickTime) can't be read here.
    if (parts.some((b) => b.type === "cmov")) return null
    found = true
    // The parts of a fragmented file name their tracks: one that is missing would stop the player.
    const fragmented = parts.some((b) => b.type === "mvex")
    for (const part of parts) {
      if (EXTRAS.has(part.type)) blank(part)
      if (part.type === "mvhd") forgetTimes(part)
      if (part.type !== "trak") continue
      const media = child(part, "mdia")
      const handler = child(media, "hdlr")
      if (handler && nameAt(handler.body + 8) === "meta" && !fragmented) {
        blankSamples(child(child(media, "minf"), "stbl"))
        blank(part)
        continue
      }
      for (const b of inside(part)) if (EXTRAS.has(b.type)) blank(b)
      for (const b of inside(media)) if (EXTRAS.has(b.type)) blank(b)
      forgetTimes(child(part, "tkhd"))
      forgetTimes(child(media, "mdhd"))
    }
  }
  return found ? file : null
}
