// Leaves out the emojis this device's font can't draw. One is tried for each emoji version (a font has a version or it
// doesn't) and one country flag (Windows draws those as letters), so it takes about 20 tiny drawings, once.
import type { EmojiSet, SetEmoji } from "@nawah/client"
import { EMOJI_FONTS } from "./emojiFont.ts"

const SIZE = 20

/** Whether a font draws `char` as one colour picture: not in the text colour (a box, letters), nor as several side by side. */
const tester = (): ((char: string) => boolean) | null => {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  ctx.font = `${SIZE - 4}px ${EMOJI_FONTS}`
  ctx.textBaseline = "top"
  const draw = (char: string, color: string) => {
    ctx.clearRect(0, 0, SIZE, SIZE)
    ctx.fillStyle = color
    ctx.fillText(char, 0, 2)
    return ctx.getImageData(0, 0, SIZE, SIZE).data
  }
  const one = ctx.measureText("😀").width
  const test = (char: string) => {
    if (ctx.measureText(char).width > one * 1.5) return false
    const black = draw(char, "#000")
    const red = draw(char, "#f00")
    return black.some((v) => v !== 0) && black.every((v, i) => v === red[i])
  }
  // A browser that blurs canvas reads (against fingerprinting) fails even this one: then nothing can be told.
  return test("😀") ? test : null
}

const isCountry = (e: SetEmoji) => /^[\u{1F1E6}-\u{1F1FF}]/u.test(e.char)

let kept: { from: EmojiSet; set: EmojiSet } | null = null

export const drawable = (set: EmojiSet): EmojiSet => {
  if (kept?.from === set) return kept.set
  const test = tester()
  if (!test) return set
  const versions = new Map<number, boolean>()
  let flags: boolean | undefined
  const shows = (e: SetEmoji) => {
    if (isCountry(e)) return (flags ??= test(e.char))
    // The oldest are everywhere, some of them drawn as plain text until asked otherwise.
    if (e.version < 5) return true
    if (!versions.has(e.version)) versions.set(e.version, test(e.char))
    return versions.get(e.version)!
  }
  kept = { from: set, set: set.map((s) => ({ ...s, emojis: s.emojis.filter(shows) })) }
  return kept.set
}
