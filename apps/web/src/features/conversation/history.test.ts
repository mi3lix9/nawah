import { describe, expect, it } from "@effect/vitest"
import { empty, paste, record, redo, undo } from "./history.ts"

const at = (text: string, caret = text.length) => ({ text, start: caret, end: caret })

describe("composer undo history", () => {
  it("a typing burst is one step; a pause starts the next", () => {
    let h = record(empty, at(""), 0, true)
    h = record(h, at("h"), 100, true)
    h = record(h, at("hi"), 200, true)
    h = record(h, at("hi "), 2000, true)
    const back = undo(h, at("hi y"))!
    expect(back.snap).toEqual(at("hi "))
    expect(undo(back.history, back.snap)!.snap).toEqual(at(""))
    expect(undo(undo(back.history, back.snap)!.history, at(""))).toBeNull()
  })

  it("a format or a mention pick is its own step, even mid-burst", () => {
    let h = record(empty, at(""), 0, true)
    h = record(h, { text: "so", start: 0, end: 2 }, 100, false)
    expect(undo(h, { text: "**so**", start: 2, end: 4 })!.snap).toEqual({ text: "so", start: 0, end: 2 })
  })

  it("redo replays what undo took back, with the caret; a new edit drops it", () => {
    const h = record(empty, at("a"), 0, false)
    const back = undo(h, at("ab"))!
    const fwd = redo(back.history, back.snap)!
    expect(fwd.snap).toEqual(at("ab"))
    expect(redo(fwd.history, fwd.snap)).toBeNull()
    expect(redo(record(back.history, at("a"), 10, true), at("ax"))).toBeNull()
  })
})

describe("paste", () => {
  it("puts multi-line plain text in place of the selection, caret after it, CRLF as LF", () => {
    expect(paste({ text: "say X done", start: 4, end: 5 }, "one\r\ntwo\nthree")).toEqual({
      text: "say one\ntwo\nthree done",
      start: 17,
      end: 17,
    })
  })
})
