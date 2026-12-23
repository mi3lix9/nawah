// Characters a reader can't see, or that change the order text is shown in, so a template could read as one thing to its
// new owner and as another to the Bot. Ordinary Arabic, Persian and Hindi text and joined emoji use some of them.

const between = (c: number, from: number, to: number) => c >= from && c <= to

const isJoiner = (c: number) => c === 0x200c || c === 0x200d
const isMark = (c: number) => c === 0x200e || c === 0x200f || c === 0x061c
const isDirection = (c: number) => between(c, 0x202a, 0x202e) || between(c, 0x2066, 0x2069)
const isTag = (c: number) => between(c, 0xe0020, 0xe007f)
const isMongolianVariation = (c: number) => between(c, 0x180b, 0x180d) || c === 0x180f
const isVariation = (c: number) => between(c, 0xfe00, 0xfe0f) || between(c, 0xe0100, 0xe01ef) || isMongolianVariation(c)
const isControl = (c: number) => (c < 32 && c !== 9 && c !== 10 && c !== 13) || between(c, 0x7f, 0x9f)
/** Never needed in a template: format controls, fillers and the unassigned part of the planes they are in. */
const isInvisible = (c: number) =>
  c === 0x00ad ||
  c === 0x034f ||
  between(c, 0x115f, 0x1160) ||
  between(c, 0x17b4, 0x17b5) ||
  c === 0x180e ||
  c === 0x200b ||
  between(c, 0x2028, 0x2029) ||
  between(c, 0x2060, 0x2065) ||
  between(c, 0x206a, 0x206f) ||
  c === 0x3164 ||
  c === 0xfeff ||
  c === 0xffa0 ||
  between(c, 0xfff0, 0xfffb) ||
  between(c, 0x1bca0, 0x1bca3) ||
  between(c, 0x1d173, 0x1d17a) ||
  (between(c, 0xe0000, 0xe0fff) && !isTag(c) && !isVariation(c))

const isArabic = (c: number) => between(c, 0x0620, 0x06ff) || between(c, 0x0750, 0x077f)
/** Letters Persian, Urdu and Kurdish have and Arabic doesn't: those languages need the non-joiner, Arabic doesn't. */
const NOT_ARABIC = new Set([0x067e, 0x0686, 0x0698, 0x06a9, 0x06af, 0x06cc, 0x06c0, 0x06be, 0x06d5, 0x06c1, 0x06d2])
/** Right-to-left letters: Hebrew, Arabic, Syriac and their presentation forms. */
const isRightToLeft = (c: number) => (between(c, 0x590, 0x8ff) && c !== 0x61c) || between(c, 0xfb1d, 0xfefc)
/** South and Southeast Asian scripts, whose letters change shape next to a joiner. */
const isIndic = (c: number) => between(c, 0x0900, 0x0dff) || between(c, 0x1000, 0x109f) || between(c, 0x1780, 0x17ff)
const isIdeograph = (c: number) =>
  between(c, 0x3400, 0x9fff) || between(c, 0xf900, 0xfaff) || between(c, 0x20000, 0x3ffff)
/** Symbols and emoji, their skin tones too. */
const isSymbol = (c: number) => between(c, 0x203c, 0x2bff) || between(c, 0x3030, 0x3299) || between(c, 0x1f000, 0x1faff)
const isKeycap = (c: number) => between(c, 48, 57) || c === 35 || c === 42

export const isHidden = (c: number): boolean =>
  isInvisible(c) || isJoiner(c) || isMark(c) || isDirection(c) || isTag(c) || isControl(c) || isVariation(c)

const variationBelongs = (c: number, previous: number, next: number) => {
  if (isMongolianVariation(c)) return between(previous, 0x1800, 0x18af)
  if (c === 0xfe0e || c === 0xfe0f)
    return isKeycap(previous) ? next === 0x20e3 : isSymbol(previous) || previous === 0xa9 || previous === 0xae
  return isIdeograph(previous) || (c === 0xfe00 && between(previous, 0x2200, 0x22ff))
}

/** What is hidden in one line, or null. */
export const hiddenText = (line: string): "invisible" | "direction" | null => {
  const points = Array.from(line, (char) => char.codePointAt(0)!)
  let flag = false
  /** Joiners in the current word. */
  let joiners = 0
  let rightToLeft: boolean | undefined
  let needsNonJoiner: boolean | undefined
  for (let i = 0; i < points.length; i++) {
    const c = points[i]!
    if (between(c, 32, 126) && !isKeycap(c)) {
      joiners = 0
      flag = false
      continue
    }
    const previous = points[i - 1] ?? 0
    const next = points[i + 1] ?? 0
    if (isDirection(c)) return "direction"
    if (isInvisible(c) || isControl(c)) return "invisible"
    if (isVariation(c) && !variationBelongs(c, previous, next)) return "invisible"
    // England's flag is a black flag followed by tags that spell its region.
    if (isTag(c) && !flag) return "invisible"
    if (isJoiner(c)) {
      joiners++
      if (isArabic(previous)) {
        // A joiner inside a word does nothing, and a non-joiner has a use in Persian: a few in a word, not one a letter.
        if (c === 0x200d && isArabic(next)) return "invisible"
        needsNonJoiner ??= points.some((other) => NOT_ARABIC.has(other))
        if (c === 0x200c && (!needsNonJoiner || joiners > 3)) return "invisible"
      } else if (!isIndic(previous) && !(c === 0x200d && (isSymbol(previous) || previous === 0xfe0f) && isSymbol(next)))
        return "invisible"
    }
    if (isMark(c)) {
      rightToLeft ??= points.some(isRightToLeft)
      if (!rightToLeft || isMark(previous) || (isRightToLeft(previous) && isRightToLeft(next))) return "direction"
    }
    flag = c === 0x1f3f4 || (flag && isTag(c))
  }
  return null
}

export const withoutHidden = (text: string): string => {
  let out = ""
  for (const char of text) {
    const c = char.codePointAt(0)!
    if (c === 9 || c === 10 || !isHidden(c)) out += char
  }
  return out
}

/** A piece of text, or a character nobody would see, by its code ("U+202E") and how many of it stand together. */
export type ShownPart = string | { readonly hidden: string; readonly count: number }

/**
 * One line as a preview may show it. Where `hiddenText` finds something, every hidden character comes out by its code,
 * so it can neither hide nor change the order of the rest. Other lines, such as Persian or joined emoji, stay whole.
 */
export const shownLine = (line: string): ReadonlyArray<ShownPart> => {
  if (hiddenText(line) === null) return [line]
  const parts: Array<ShownPart> = []
  let text = ""
  for (const char of line) {
    const c = char.codePointAt(0)!
    if (!isHidden(c)) {
      text += char
      continue
    }
    const hidden = `U+${c.toString(16).toUpperCase().padStart(4, "0")}`
    const last = parts.at(-1)
    if (text === "" && typeof last === "object" && last.hidden === hidden) {
      parts[parts.length - 1] = { hidden, count: last.count + 1 }
      continue
    }
    if (text !== "") parts.push(text)
    text = ""
    parts.push({ hidden, count: 1 })
  }
  if (text !== "") parts.push(text)
  return parts
}
