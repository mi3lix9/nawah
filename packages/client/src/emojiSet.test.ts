import { describe, expect, it } from "@effect/vitest"
import { emojiIn, StickerEmoji } from "@nawah/contracts"
import { Schema } from "effect"
import { ALL_EMOJIS } from "./emoji.ts"
import { EMOJI_DATA } from "./emojiData.ts"
import {
  EMOJI_SECTIONS,
  findEmoji,
  loadEmojiSet,
  parseEmojiSet,
  parseTones,
  rememberTone,
  searchEmojiSet,
  toneChoices,
  tonedEmoji,
  toneLabel,
} from "./emojiSet.ts"

const set = parseEmojiSet(EMOJI_DATA)
const all = set.flatMap((s) => s.emojis)
const named = (name: string) => all.find((e) => e.name === name)!
const search = (q: string) => searchEmojiSet(set, q).map((e) => e.char)

describe("emoji set", () => {
  it("holds every emoji once, named, in the panel's sections", () => {
    expect(set.map((s) => s.id)).toEqual(EMOJI_SECTIONS.map((s) => s.id))
    expect(all.length).toBe(1923)
    expect(new Set(all.map((e) => e.char)).size).toBe(all.length)
    expect(all.every((e) => e.char !== "" && e.name !== "" && e.words.length > 0 && e.version > 0)).toBe(true)
    for (const s of EMOJI_SECTIONS)
      expect(set.find((x) => x.id === s.id)!.emojis.some((e) => e.char === s.icon)).toBe(true)
  })

  it("every emoji, in every skin tone, can be a sticker's tag, and is read whole", () => {
    const every = [
      ...ALL_EMOJIS.map((e) => e.char),
      ...all.flatMap((e) => ["", ...toneChoices(e).flat()].map((tone) => tonedEmoji(e, tone))),
    ]
    expect(every.length).toBeGreaterThan(3500)
    expect(every.filter((e) => !Schema.is(StickerEmoji)(e))).toEqual([])
    expect(every.filter((e) => emojiIn(`a${e}b`)[0]?.emoji !== e)).toEqual([])
  })

  it("has everything the small set has", () => {
    expect(ALL_EMOJIS.filter((e) => !findEmoji(set, e.char)).map((e) => e.char)).toEqual([])
  })

  it("loads the same set, once", async () => {
    const first = await loadEmojiSet()
    expect(first).toEqual(set)
    expect(await loadEmojiSet()).toBe(first)
  })

  it("search: names before other words, every word must match, no cap", () => {
    expect(search("thumbs up")[0]).toBe("👍")
    expect(search("fire")[0]).toBe("🔥")
    expect(search("tada")).toContain("🎉")
    expect(search(":+1:")).toContain("👍")
    expect(search("thumbs_down")[0]).toBe("👎")
    expect(search("saudi")).toEqual(["🇸🇦"])
    expect(search("cote")).toContain("🇨🇮")
    expect(search("Côte")).toContain("🇨🇮")
    expect(search("shawarma")).toContain("🥙")
    expect(search("flag").length).toBeGreaterThan(250)
    expect(search("👍🏽")).toEqual(["👍"])
    expect(search("  ")).toEqual([])
    expect(search("zzzzqq")).toEqual([])
  })

  it("skin tones: one, two people, and none where there are none", () => {
    expect(tonedEmoji(named("thumbs up"), "3")).toBe("👍🏽")
    expect(tonedEmoji(named("victory hand"), "5")).toBe("✌🏿")
    expect(tonedEmoji(named("handshake"), "2")).toBe("🤝🏼")
    expect(tonedEmoji(named("handshake"), "15")).toBe("🫱🏻‍🫲🏿")
    expect(tonedEmoji(named("people holding hands"), "4")).toBe("🧑🏾‍🤝‍🧑🏾")
    expect(tonedEmoji(named("thumbs up"), "15")).toBe("👍")
    expect(tonedEmoji(named("grinning face"), "3")).toBe("😀")
    expect(tonedEmoji(named("thumbs up"), "9")).toBe("👍")
    expect(toneChoices(named("grinning face"))).toEqual([])
    expect(toneChoices(named("thumbs up"))).toEqual([["", "1", "2", "3", "4", "5"]])
    expect(toneChoices(named("handshake")).flat()).toHaveLength(26)
    expect(toneLabel("15")).toBe("light skin tone, dark skin tone")
  })

  it("finds an emoji from any tone it was picked in", () => {
    expect(findEmoji(set, "👍🏽")?.name).toBe("thumbs up")
    expect(findEmoji(set, "🫱🏻‍🫲🏿")?.name).toBe("handshake")
    expect(findEmoji(set, "❤")?.name).toBe("red heart")
    expect(findEmoji(set, "x")).toBeUndefined()
  })

  it("remembers a tone per emoji, and forgets it", () => {
    const one = rememberTone({}, "👍", "3")
    expect(rememberTone(one, "👋", "1")).toEqual({ "👍": "3", "👋": "1" })
    expect(rememberTone(one, "👍", "")).toEqual({})
    expect(parseTones(JSON.stringify(one))).toEqual(one)
    expect(parseTones(null)).toEqual({})
    expect(parseTones("nope")).toEqual({})
    expect(parseTones('{"👍":3}')).toEqual({})
  })
})
