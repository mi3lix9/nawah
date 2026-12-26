import { describe, expect, it } from "vitest"
import { applyTag, charsLeft, splitLong, tagQuery } from "./compose.ts"

describe("charsLeft", () => {
  it("says how many are left only close to the limit, and how many too many past it", () => {
    expect(charsLeft("a".repeat(7000))).toBeNull()
    expect(charsLeft("a".repeat(7820))).toBe(180)
    expect(charsLeft(` ${"a".repeat(8000)} `)).toBe(0)
    expect(charsLeft("a".repeat(8312))).toBe(-312)
  })
})

describe("splitLong", () => {
  it("leaves what fits as it is", () => {
    expect(splitLong("hello", 10)).toEqual(["hello"])
    expect(splitLong("  ", 10)).toEqual([])
  })
  it("cuts at a paragraph, else a line, else a sentence, else a word, near the end", () => {
    expect(splitLong("one two\n\nthree four", 14)).toEqual(["one two", "three four"])
    expect(splitLong("one two\nthree four", 14)).toEqual(["one two", "three four"])
    expect(splitLong("One two. Three four", 14)).toEqual(["One two.", "Three four"])
    expect(splitLong("one two three four", 14)).toEqual(["one two three", "four"])
  })
  it("cuts a word only when it is longer than a message, never inside a letter", () => {
    expect(splitLong("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"])
    expect(splitLong("ab😂😂", 3)).toEqual(["ab", "😂", "😂"])
  })
  it("loses no word, and every part fits", () => {
    const text = Array.from({ length: 4000 }, (_, i) => `word${i}`).join(" ")
    const parts = splitLong(text)
    expect(parts.every((p) => p.length <= 8000)).toBe(true)
    expect(parts.join(" ")).toBe(text)
  })
})

describe("tagQuery", () => {
  it("reads the #tag being typed, in Latin or Arabic letters, and not a heading", () => {
    expect(tagQuery("ready for #rel")).toEqual({ query: "rel", start: 10 })
    expect(tagQuery("#")).toEqual({ query: "", start: 0 })
    expect(tagQuery("جاهز #إصد")).toEqual({ query: "إصد", start: 5 })
    expect(tagQuery("# Title")).toBeNull()
    expect(tagQuery("a#b")).toBeNull()
    expect(applyTag("ready for #rel", 10, "release")).toBe("ready for #release ")
  })
})
