import { describe, expect, it } from "vitest"
import { contentWords, filterEntry, foldForFilter, makeWordFilter } from "./wordFilter.ts"

const refuses = (entries: ReadonlyArray<string>, text: string) => makeWordFilter(entries)(text)

describe("foldForFilter", () => {
  it("reads the ways of writing one Arabic word as one", () => {
    const one = foldForFilter("مدرسه")
    for (const written of ["مدرسة", "مَدْرَسَةٌ", "مـــدرسة", "مد\u200cرسة", "مد\u200fرسة", "ﻣﺪﺭﺳﺔ"])
      expect(foldForFilter(written)).toBe(one)
    expect(foldForFilter("أإآٱ")).toBe("اااا")
    expect(foldForFilter("على ؤئ ک ی")).toBe("علي وي ك ي")
  })
  it("reads Latin letters without case, accents or fancy forms", () => {
    expect(foldForFilter("Ｂäd 𝐁𝐚𝐝 b\u00ada\u200bd")).toBe("bad bad bad")
  })
})

describe("words", () => {
  it("whole words, never parts of one", () => {
    expect(refuses(["badger"], "A BADGER, here")).toBe(true)
    expect(refuses(["badger"], "badgered badgers")).toBe(false)
    expect(refuses(["badger"], "honey_badger")).toBe(true)
  })
  it("simple swaps, inside a word that has letters", () => {
    for (const w of ["b4dger", "b@dger", "B4DG3R", "baaaadger", "bаdger" /* a Cyrillic а */])
      expect(refuses(["badger"], w)).toBe(true)
    for (const w of ["s1lly", "si11y", "$illy", "s!lly", "sillllly"]) expect(refuses(["silly"], w)).toBe(true)
    expect(refuses(["seat"], "5347")).toBe(false)
    expect(refuses(["ass"], "the A55 road")).toBe(false)
  })
  it("a number stays that number", () => {
    expect(refuses(["1234"], "call 1234")).toBe(true)
    expect(refuses(["1234"], "call 12345")).toBe(false)
  })
  it("Russian isn't read as Latin", () => {
    expect(refuses(["cop"], "сор")).toBe(false)
  })
  it("an Arabic word behind the article or a prefix", () => {
    for (const w of ["قمار", "القمار", "والقمار", "بالقِمار", "للقمار", "وقمار", "بقمار"])
      expect(refuses(["قمار"], w)).toBe(true)
    for (const w of ["مقمار", "قماري"]) expect(refuses(["قمار"], w)).toBe(false)
    // Three letters are too few for a prefix alone, two for the article too.
    expect(refuses(["خمر"], "الخمر")).toBe(true)
    expect(refuses(["خمر"], "بخمر")).toBe(false)
    expect(refuses(["كس"], "الكس")).toBe(false)
  })
  it("a phrase, in order, whatever stands between its words", () => {
    expect(refuses(["free gold"], "Get FREE\n**gold** now")).toBe(true)
    expect(refuses(["free gold"], "gold, free")).toBe(false)
    expect(refuses(["free gold"], "free yellow gold")).toBe(false)
  })
  it("a list without anything refuses nothing", () => {
    expect(refuses([], "anything")).toBe(false)
    expect(refuses(["", "!", "a"], "a !")).toBe(false)
  })
})

describe("links", () => {
  it("a site, its pages and what is under it", () => {
    for (const text of [
      "https://bad.com",
      "see bad.com.",
      "http://www.BAD.com/x?y=1",
      "shop.bad.com",
      "الموقع:bad.com",
      "[here](https://bad.com/a)",
      "b\u200bad.com",
      "https://x@bad.com",
    ])
      expect(refuses(["https://www.bad.com/"], text)).toBe(true)
    for (const text of ["notbad.com", "bad.community", "bad.com.au", "bad com", "my-bad.com"])
      expect(refuses(["bad.com"], text)).toBe(false)
  })
  it("one page of a site", () => {
    expect(refuses(["t.me/scam"], "https://t.me/scam?x")).toBe(true)
    expect(refuses(["t.me/scam"], "https://t.me/scammers t.me/other")).toBe(false)
  })
  it("a long text without a break is read in no time", () => {
    const started = performance.now()
    refuses(["bad.com", "badger"], "a.".repeat(50_000) + "@".repeat(50_000))
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

it("filterEntry: what is the same entry, and what is none", () => {
  expect(filterEntry(" Https://www.Bad.com/ ")).toEqual({ key: "bad.com", link: true })
  expect(filterEntry("القِمـار")).toEqual({ key: "القمار", link: false })
  expect(filterEntry("Free   gold!")).toEqual({ key: "free gold", link: false })
  expect(filterEntry("a")).toBeNull()
  expect(filterEntry("؟!")).toBeNull()
})

it("contentWords: what people wrote into a poll, a list, a place or a contact", () => {
  const id = (s: string) => ({ id: s, text: s }) as never
  expect(
    contentWords({
      _tag: "poll",
      poll: { question: "q", options: [id("a"), id("b")], multiple: false, anonymous: true },
    }),
  ).toEqual(["q", "a", "b"])
  expect(contentWords({ _tag: "todo", todo: { title: "t", items: [id("a")], othersCanMark: true } })).toEqual([
    "t",
    "a",
  ])
  expect(contentWords(null)).toEqual([])
})
