import { describe, expect, it } from "@effect/vitest"
import { formatForKey, runs } from "./editor.ts"

describe("runs: the composer's text cut where its styles change", () => {
  it("nested spans give each run every kind that covers it, and keep the text whole", () => {
    const text = "a **b** c"
    const out = runs(text, [
      { from: 2, to: 7, kind: "strong" },
      { from: 2, to: 4, kind: "marker" },
      { from: 5, to: 7, kind: "marker" },
    ])
    expect(out).toEqual([
      { text: "a ", kinds: [] },
      { text: "**", kinds: ["strong", "marker"] },
      { text: "b", kinds: ["strong"] },
      { text: "**", kinds: ["strong", "marker"] },
      { text: " c", kinds: [] },
    ])
    expect(out.map((r) => r.text).join("")).toBe(text)
  })

  it("no spans is one plain run; empty text is none", () => {
    expect(runs("hi", [])).toEqual([{ text: "hi", kinds: [] }])
    expect(runs("", [])).toEqual([])
  })
})

describe("formatForKey: ⌘/Ctrl shortcuts", () => {
  it("B, I, K, E and ⇧X", () => {
    expect(formatForKey("b", false)).toBe("bold")
    expect(formatForKey("I", false)).toBe("italic")
    expect(formatForKey("k", false)).toBe("link")
    expect(formatForKey("e", false)).toBe("code")
    expect(formatForKey("X", true)).toBe("strike")
    expect(formatForKey("x", false)).toBeNull()
    expect(formatForKey("b", true)).toBeNull()
  })
})
