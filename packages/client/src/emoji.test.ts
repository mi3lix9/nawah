import { describe, expect, it } from "@effect/vitest"
import { ALL_EMOJIS, EMOJI_CATEGORIES, insertAt, parseRecent, pushRecent, RECENT_MAX, searchEmoji } from "./emoji.ts"

describe("emoji", () => {
  it("every emoji has a char and a name, and none repeats", () => {
    for (const e of ALL_EMOJIS) {
      expect(e.char).not.toBe("")
      expect(e.words.length).toBeGreaterThan(0)
    }
    expect(new Set(ALL_EMOJIS.map((e) => e.char)).size).toBe(ALL_EMOJIS.length)
    expect(EMOJI_CATEGORIES.every((c) => c.emojis.some((e) => e.char === c.icon))).toBe(true)
  })

  it("search matches word prefixes, all of them", () => {
    expect(searchEmoji("thumbs").map((e) => e.char)).toEqual(["👍", "👎"])
    expect(searchEmoji("red hea").map((e) => e.char)).toEqual(["❤️"])
    expect(searchEmoji("  ")).toEqual([])
    expect(searchEmoji("zzzzqq")).toEqual([])
    expect(searchEmoji("e").length).toBeLessThanOrEqual(64)
  })

  it("recents: newest first, no repeats, capped", () => {
    expect(pushRecent(["😀", "👍"], "👍")).toEqual(["👍", "😀"])
    const many = Array.from({ length: 40 }, (_, i) => String(i))
    expect(pushRecent(many, "x")).toHaveLength(RECENT_MAX)
    expect(pushRecent(many, "x")[0]).toBe("x")
  })

  it("inserts at the caret, replaces a selection, and appends with no selection", () => {
    expect(insertAt("hi there", { start: 2, end: 2 }, "👋")).toEqual({
      text: "hi👋 there",
      sel: { start: 4, end: 4 },
    })
    expect(insertAt("hi there", { start: 3, end: 8 }, "🎉")).toEqual({ text: "hi 🎉", sel: { start: 5, end: 5 } })
    expect(insertAt("hi", null, "🙂")).toEqual({ text: "hi🙂", sel: { start: 4, end: 4 } })
    expect(insertAt("hi", { start: 99, end: 120 }, "🙂").text).toBe("hi🙂")
  })

  it("reads saved recents: deduped, capped, and nothing from bad data", () => {
    expect(parseRecent('["😀","👍","😀"]')).toEqual(["😀", "👍"])
    expect(parseRecent(JSON.stringify(Array.from({ length: 40 }, (_, i) => String(i))))).toHaveLength(RECENT_MAX)
    expect(parseRecent(null)).toEqual([])
    expect(parseRecent("nope")).toEqual([])
    expect(parseRecent("[1]")).toEqual([])
  })
})
