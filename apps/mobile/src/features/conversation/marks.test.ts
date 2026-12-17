import { describe, expect, it } from "@effect/vitest"
import { markRuns, mentionHandles, runStyle } from "./marks.ts"

const c = { muted: "#m", surface2: "#s2", mention: "#mn", accentSoft: "#as", accent: "#a" }

describe("markRuns", () => {
  it("cuts the text at every span edge and keeps every covering kind, nested spans included", () => {
    // "> **hi** x" : quote over all, strong over "**hi**", markers on "> ", "**", "**"
    const text = "> **hi** x"
    const runs = markRuns(text, [
      { from: 0, to: 10, kind: "quote" },
      { from: 0, to: 2, kind: "marker" },
      { from: 2, to: 8, kind: "strong" },
      { from: 2, to: 4, kind: "marker" },
      { from: 6, to: 8, kind: "marker" },
    ])
    expect(runs).toEqual([
      { text: "> ", kinds: ["quote", "marker"] },
      { text: "**", kinds: ["quote", "strong", "marker"] },
      { text: "hi", kinds: ["quote", "strong"] },
      { text: "**", kinds: ["quote", "strong", "marker"] },
      { text: " x", kinds: ["quote"] },
    ])
    expect(runs.map((r) => r.text).join("")).toBe(text)
  })

  it("is one plain run without spans, and none for empty text", () => {
    expect(markRuns("plain", [])).toEqual([{ text: "plain", kinds: [] }])
    expect(markRuns("", [])).toEqual([])
  })

  it("clamps spans that run past the text (a stale highlight while typing)", () => {
    expect(markRuns("ab", [{ from: 1, to: 9, kind: "em" }])).toEqual([
      { text: "a", kinds: [] },
      { text: "b", kinds: ["em"] },
    ])
  })
})

describe("runStyle", () => {
  it("dims markers and styles what they wrap", () => {
    expect(runStyle(["strong", "marker"], c)).toEqual({ fontWeight: "700", color: c.muted })
    expect(runStyle(["em", "del"], c)).toEqual({ fontStyle: "italic", textDecorationLine: "line-through" })
    expect(runStyle(["code"], c)).toEqual({ fontFamily: "monospace", backgroundColor: c.surface2 })
    expect(runStyle(["mention"], c)).toEqual({ color: c.mention, backgroundColor: c.accentSoft, fontWeight: "500" })
    expect(runStyle(["link"], c)).toEqual({ color: c.accent })
    expect(runStyle([], c)).toEqual({})
  })

  it("keeps a marker dimmed inside a link or mention", () => {
    expect(runStyle(["link", "marker"], c).color).toBe(c.muted)
  })
})

describe("mentionHandles", () => {
  it("is case-insensitive: @Sara is sara, as the parser says", () => {
    expect(mentionHandles("hi @Sara", [{ start: 3, end: 8 }])).toEqual(new Set(["sara"]))
  })

  it("only handles the server resolved at send time count as mentions", () => {
    const body = "hi @sara and @nobody"
    expect(mentionHandles(body, [{ start: 3, end: 8 }])).toEqual(new Set(["sara"]))
  })
})
