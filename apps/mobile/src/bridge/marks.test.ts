import { describe, expect, it } from "@effect/vitest"
import { chunks, mergeMarks } from "./marks.ts"

describe("mergeMarks", () => {
  it("keeps one mark per conversation, the highest seq, in first-seen order", () => {
    expect(
      mergeMarks([
        { conversationId: "c1", seq: 3 },
        { conversationId: "c2", seq: 1 },
        { conversationId: "c1", seq: 5 },
        { conversationId: "c1", seq: 4 },
      ]),
    ).toEqual([
      { conversationId: "c1", seq: 5 },
      { conversationId: "c2", seq: 1 },
    ])
    expect(mergeMarks([])).toEqual([])
  })
})

describe("chunks", () => {
  it("splits into parts of at most n, none when empty", () => {
    const xs = Array.from({ length: 205 }, (_, i) => i)
    expect(chunks(xs, 100).map((c) => c.length)).toEqual([100, 100, 5])
    expect(chunks(xs, 100).flat()).toEqual(xs)
    expect(chunks([], 100)).toEqual([])
  })
})
