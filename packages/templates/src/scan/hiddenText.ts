// Characters a reader can't see, or that change the order text is shown in, so a template could read as one thing to its
// new owner and as another to the Bot. Ordinary Arabic, Persian and Hindi text and joined emoji use some of them.

const isVariation = (c: number) => (c >= 0xfe00 && c <= 0xfe0f) || (c >= 0xe0100 && c <= 0xe01ef)
const isTag = (c: number) => c >= 0xe0000 && c <= 0xe007f
const isJoiner = (c: number) => c === 0x200c || c === 0x200d
const isMark = (c: number) => c === 0x200e || c === 0x200f || c === 0x061c
const isDirection = (c: number) => (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)
const isInvisible = (c: number) =>
  c === 0x00ad ||
  c === 0x034f ||
  c === 0x115f ||
  c === 0x1160 ||
  c === 0x180e ||
  c === 0x200b ||
  (c >= 0x2060 && c <= 0x2064) ||
  (c >= 0x206a && c <= 0x206f) ||
  c === 0x3164 ||
  c === 0xfeff ||
  c === 0xffa0
const isControl = (c: number) => (c < 32 && c !== 9 && c !== 10 && c !== 13) || (c >= 0x7f && c <= 0x9f)

/** Right-to-left letters: Hebrew, Arabic, Syriac and their presentation forms. */
const isRightToLeft = (c: number) => (c >= 0x590 && c <= 0x8ff && c !== 0x61c) || (c >= 0xfb1d && c <= 0xfefc)

export const isHidden = (c: number): boolean =>
  isInvisible(c) || isJoiner(c) || isMark(c) || isDirection(c) || isTag(c) || isControl(c) || isVariation(c)

/** What is hidden in one line, or null. */
export const hiddenText = (line: string): "invisible" | "direction" | null => {
  let previous = 0
  let flag = false
  let rightToLeft: boolean | undefined
  for (const char of line) {
    const c = char.codePointAt(0)!
    if (isDirection(c)) return "direction"
    if (isInvisible(c) || isControl(c)) return "invisible"
    if (isVariation(c)) {
      if (isVariation(previous)) return "invisible"
    } else if (isTag(c)) {
      // England's flag is a black flag followed by tags that spell its region.
      if (!flag) return "invisible"
    } else if (isJoiner(c)) {
      // Between two letters of a joining script, or inside an emoji.
      if (previous < 0x600 || (previous !== 0xfe0f && isHidden(previous))) return "invisible"
    } else if (isMark(c)) {
      if (isMark(previous)) return "direction"
      rightToLeft ??= Array.from(line).some((other) => isRightToLeft(other.codePointAt(0)!))
      if (!rightToLeft) return "direction"
    }
    flag = c === 0x1f3f4 || (flag && isTag(c))
    previous = c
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
