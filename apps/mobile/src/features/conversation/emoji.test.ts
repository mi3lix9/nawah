import { describe, expect, it } from "@effect/vitest"
import { EMOJI_CATEGORIES } from "@nawah/client"
import {
  deleteBack,
  EMOJI_COLS,
  HEADER_H,
  lastGraphemeLengthFallback,
  panelRows,
  panelSections,
  ROW_H,
  rowLayout,
} from "./emoji.ts"

describe("deleteBack", () => {
  it("deletes the character before the caret", () => {
    expect(deleteBack("abc", { start: 2, end: 2 })).toEqual({ text: "ac", sel: { start: 1, end: 1 } })
  })
  it("deletes the selection", () => {
    expect(deleteBack("abcd", { start: 1, end: 3 })).toEqual({ text: "ad", sel: { start: 1, end: 1 } })
  })
  it("does nothing at the start", () => {
    expect(deleteBack("abc", { start: 0, end: 0 })).toEqual({ text: "abc", sel: { start: 0, end: 0 } })
  })
  it("deletes a whole emoji: surrogate pair, ZWJ sequence, skin tone, flag, variation selector", () => {
    for (const e of ["😀", "🧑‍💻", "👍🏽", "🇸🇦", "❤️", "👨‍👩‍👧"]) {
      const text = `hi ${e}`
      expect(deleteBack(text, null).text).toBe("hi ")
    }
  })
  it("deletes at the end when there is no selection", () => {
    expect(deleteBack("ab", null)).toEqual({ text: "a", sel: { start: 1, end: 1 } })
  })
})

describe("lastGraphemeLengthFallback (no Intl.Segmenter)", () => {
  it("keeps emoji whole", () => {
    for (const e of ["😀", "🧑‍💻", "👍🏽", "🇸🇦", "❤️", "👨‍👩‍👧", "a"])
      expect(lastGraphemeLengthFallback(`x${e}`)).toBe(e.length)
  })
  it("is 0 for empty text", () => {
    expect(lastGraphemeLengthFallback("")).toBe(0)
  })
})

describe("panelRows", () => {
  it("leads with Recent only when there are recents", () => {
    expect(panelSections([])[0]!.id).toBe(EMOJI_CATEGORIES[0]!.id)
    expect(panelSections(["😀"])[0]!.label).toBe("Recent")
  })
  it("puts a header then rows of 8, and each section's offset", () => {
    const { rows, offsets } = panelRows([
      { id: "a", label: "A", icon: null, chars: Array.from({ length: 9 }, () => "😀") },
      { id: "b", label: "B", icon: "🐻", chars: ["🐻"] },
    ])
    expect(rows.map((r) => (r.kind === "header" ? r.label : r.chars.length))).toEqual(["A", EMOJI_COLS, 1, "B", 1])
    expect(offsets).toEqual({ a: 0, b: HEADER_H + 2 * ROW_H })
    expect(rowLayout(rows, 3)).toEqual({ length: HEADER_H, offset: offsets.b, index: 3 })
  })
})
