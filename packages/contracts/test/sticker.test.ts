import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  emojiIn,
  keepStickers,
  LiveEvent,
  Message,
  MESSAGE_AGENT_DEFAULTS,
  Reaction,
  StickerEmoji,
  type StickerSpan,
} from "../src/index.ts"

const isEmoji = Schema.is(StickerEmoji)
const st = (n: number) => `st_00000000-0000-7000-8000-00000000000${n}` as StickerSpan["stickerId"]
const span = (n: number, start: number, end = start + 2): StickerSpan => ({ stickerId: st(n), start, end })

describe("sticker emoji", () => {
  it("takes one emoji of every kind", () => {
    const scotland = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}"
    for (const e of ["😀", "👋🏽", "❤️", "❤", "☝🏿", "🏳️‍🌈", "👨‍👩‍👧‍👦", "👨🏻‍❤️‍💋‍👨🏼", "🇸🇦", scotland, "#️⃣", "1⃣", "🫩"])
      expect(isEmoji(e), e).toBe(true)
  })
  it("refuses words, mentions, links, more than one emoji and stray parts", () => {
    for (const e of [
      "",
      "@everyone",
      "@ali",
      "https://a.b",
      "a",
      "1",
      "#",
      " ",
      "😀😀",
      "😀 ",
      "😀a",
      "@😀",
      "🇸",
      "🇸🇦🇸",
      "🏽",
      "\u200D",
      "\uFE0F",
      "😀\u200D",
      "😀\n",
      "\u{1F3F4}\u{E0067}",
    ])
      expect(isEmoji(e), JSON.stringify(e)).toBe(false)
  })
  it("reads whole emoji out of a text", () => {
    expect(emojiIn("a 👍🏽 1 #️⃣👋").map((e) => [e.emoji, e.start])).toEqual([
      ["👍🏽", 2],
      ["#️⃣", 9],
      ["👋", 12],
    ])
  })
})

describe("keepStickers: an edit by a client that doesn't know them", () => {
  const keep = (old: string, spans: ReadonlyArray<StickerSpan>, body: string) =>
    keepStickers({ body: old, stickers: spans }, body).map((s) => [s.stickerId, s.start] as const)
  it("keeps one whose text is still there, moved with the text around it", () => {
    expect(keep("hi 👋", [span(1, 3)], "hi 👋")).toEqual([[st(1), 3]])
    expect(keep("hi 👋", [span(1, 3)], "hello there 👋 you")).toEqual([[st(1), 12]])
    expect(keep("👋 🔥", [span(1, 0), span(2, 3)], "🔥 👋")).toEqual([
      [st(2), 0],
      [st(1), 3],
    ])
    expect(keep("👋 a 🔥", [span(1, 0), span(2, 5)], "so 👋 b 🔥")).toEqual([
      [st(1), 3],
      [st(2), 8],
    ])
    expect(keep("👋 a 🔥", [span(1, 0), span(2, 5)], "a 🔥")).toEqual([[st(2), 2]])
  })
  it("two of the same sticker stay two; two that share an emoji stay themselves", () => {
    expect(keep("👋 x 👋", [span(1, 0), span(1, 5)], "👋 yy 👋")).toEqual([
      [st(1), 0],
      [st(1), 6],
    ])
    expect(keep("👋 x 👋", [span(1, 0), span(2, 5)], "👋 yy 👋")).toEqual([
      [st(1), 0],
      [st(2), 6],
    ])
  })
  it("knows a typed emoji from the sticker by the text that didn't change", () => {
    expect(keep("👋 x 👋", [span(1, 5)], "👋 yy 👋")).toEqual([[st(1), 6]])
    expect(keep("👋 x", [span(1, 0)], "👋 x 👋")).toEqual([[st(1), 0]])
    expect(keep("x 👋", [span(1, 2)], "👋 x 👋")).toEqual([[st(1), 5]])
  })
  it("drops one that could as well be typed, gone, or part of another emoji now", () => {
    expect(keep("👋", [span(1, 0)], "👋👋")).toEqual([])
    expect(keep("👋s b", [span(1, 0)], "👋👋 b")).toEqual([])
    expect(keep("👋👋", [span(1, 0)], "👋")).toEqual([])
    expect(keep("hi 👋", [span(1, 3)], "hi")).toEqual([])
    expect(keep("hi 👋", [span(1, 3)], "hi 👋🏽")).toEqual([])
    expect(keep("hi", [], "hi 👋")).toEqual([])
  })
})

describe("sticker fields from an older server", () => {
  it("a Message without stickers and a Reaction without sticker decode", () => {
    const message = {
      ...MESSAGE_AGENT_DEFAULTS,
      id: "m_1",
      conversationId: "c_1",
      seq: 1,
      authorId: "p_1",
      kind: "text",
      body: "👋",
      threadRootId: null,
      threadTitle: null,
      tags: [],
      channelId: null,
      signature: null,
      views: null,
      threadClosedAt: null,
      threadClosedBy: null,
      alsoSentToRoom: false,
      replyTo: null,
      forwardedFrom: null,
      forwardedFromName: null,
      deciderId: null,
      mentions: [],
      reactions: [{ emoji: "👋", memberIds: ["p_1"] }],
      replyCount: 0,
      lastReplyAt: null,
      botTurnId: null,
      ref: null,
      streaming: false,
      editedAt: null,
      deletedAt: null,
      createdAt: 0,
      content: null,
    }
    const read = Schema.decodeUnknownSync(Message)(message)
    expect(read.stickers).toEqual([])
    expect(read.reactions[0]!.sticker).toBe(null)
    expect(Schema.decodeUnknownSync(Reaction)({ emoji: "👋", memberIds: [] })).toEqual({
      emoji: "👋",
      memberIds: [],
      sticker: null,
    })
  })
  it("no LiveEvent is about stickers: apps from before them couldn't read it", () => {
    expect(Schema.is(LiveEvent)({ _tag: "StickersChanged" })).toBe(false)
  })
})
