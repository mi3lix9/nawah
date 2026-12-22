import { findMentionTokens, type MessageSticker, type Sticker, type StickerLibrary } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { messageText } from "./html.ts"
import { parseMarkdown } from "./markdown.ts"
import {
  animationMs,
  bigSticker,
  bigStickerOf,
  draftOfMessage,
  emojiSuggestions,
  lottieSize,
  packLinkIn,
  pickName,
  refitStickers,
  refresher,
  resolveStickers,
  searchStickers,
  spansOf,
  splitStickers,
  stickerCandidates,
  stickerNameFrom,
  stickerNameInput,
  stickerQuery,
} from "./stickers.ts"

const sticker = (name: string, ...tags: ReadonlyArray<string>): Sticker => ({
  id: `st_${name}` as never,
  packId: "sp_1" as never,
  mediaId: `md_${name}` as never,
  format: "image",
  width: 1,
  height: 1,
  name,
  tags,
  soundMediaId: null,
  soundMs: null,
})
const cat = sticker("cat", "🐱")
const bigCat = sticker("big_cat", "🐱", "🦁")
const family = sticker("family", "👨‍👩‍👧‍👦")
const pack = (stickers: ReadonlyArray<Sticker>, id = "sp_1", name = "Zoo") => ({
  id: id as never,
  name,
  owner: { _tag: "Person" as const, personId: "p_1" as never, name: "Me" },
  share: "private" as const,
  stickers,
  canEdit: true,
  createdAt: 0,
})
const lib: StickerLibrary = { packs: [pack([cat, bigCat, family])], groupPacks: [], saved: [] }
const resolve = (draft: string, picks = {}) => resolveStickers(draft, picks, lib)
const over = (b: { body: string; stickers: ReadonlyArray<MessageSticker> }) =>
  b.stickers.map((s) => b.body.slice(s.start, s.end))

describe("stickers in a draft", () => {
  it("tokens become fallback emoji with a span over each", () => {
    const r = resolve("  hi :cat: and :family: bye ")
    assert.strictEqual(r.body, "hi 🐱 and 👨‍👩‍👧‍👦 bye")
    assert.deepStrictEqual(over(r), ["🐱", "👨‍👩‍👧‍👦"])
    assert.deepStrictEqual(spansOf(r.stickers)[0], { stickerId: cat.id, start: 3, end: 5 })
  })
  it("mentions stay over their handles when tokens get shorter or longer", () => {
    const { body, stickers } = resolve(":big_cat: @ali look :family: @omar :cat:")
    assert.deepStrictEqual(
      findMentionTokens(body).map((m) => body.slice(m.start, m.end)),
      ["@ali", "@omar"],
    )
    assert.deepStrictEqual(over({ body, stickers }), ["🐱", "👨‍👩‍👧‍👦", "🐱"])
  })
  it("leaves unknown names, times, code and links alone", () => {
    for (const same of ["10:30:45", ":nope:", "`:cat:`", "```\n:cat:\n```", "https://x.dev/:cat:/a", ":CAT:", ": cat:"])
      assert.deepStrictEqual(resolve(same), { body: same, stickers: [] })
    assert.strictEqual(resolve("10:30:cat:").body, "10:30🐱")
    assert.strictEqual(resolve(":cat::cat:").body, "🐱🐱")
  })
  it("a picked sticker wins over my library's of the same name", () => {
    const other = { ...cat, id: "st_other" as never, tags: ["😺"] }
    assert.deepStrictEqual(resolve(":cat:", { cat: other }), bigSticker(other))
    assert.strictEqual(pickName(cat, { cat: other }), "cat_2")
    assert.strictEqual(pickName(other, { cat: other }), "cat")
    assert.isAtMost(pickName({ ...cat, name: "a".repeat(32) }, { ["a".repeat(32)]: cat }).length, 32)
  })
  it("a picked sticker edited since is sent as my library has it now", () => {
    assert.strictEqual(resolve(":cat:", { cat: { ...cat, tags: ["😺"] } }).body, "🐱")
  })
  it("a refused body takes the stickers' new emoji, and its spans move along", () => {
    const b = resolve("a :cat: b :family: c :cat:")
    const r = refitStickers(b, [{ ...cat, tags: ["1️⃣"] }])
    assert.strictEqual(r.body, "a 1️⃣ b 👨‍👩‍👧‍👦 c 1️⃣")
    assert.deepStrictEqual(over(r), ["1️⃣", "👨‍👩‍👧‍👦", "1️⃣"])
    assert.deepStrictEqual(refitStickers(b, [cat]), b)
  })
  it("a sent message goes to a draft and back unchanged", () => {
    const other = { ...cat, id: "st_other" as never }
    const body = "a 🐱 b 🐱 @ali 👨‍👩‍👧‍👦"
    const at = (s: Sticker, start: number) => ({ sticker: s, start, end: start + s.tags[0]!.length })
    const stickers = [at(cat, 2), at(other, 7), at(family, body.indexOf("👨"))]
    const d = draftOfMessage({ body, stickers })
    assert.strictEqual(d.text, "a :cat: b :cat_2: @ali :family:")
    // None of them is in my library any more: still the same stickers.
    const empty = { packs: [], groupPacks: [], saved: [] }
    assert.deepStrictEqual(resolveStickers(d.text, d.picks, empty), { body, stickers })
  })
  it("plain words that look like a token stay words after an edit", () => {
    const body = "🐱 means :cat:"
    const d = draftOfMessage({ body, stickers: [{ sticker: cat, start: 0, end: 2 }] })
    const empty = { packs: [], groupPacks: [], saved: [] }
    assert.strictEqual(d.text, ":cat_2: means :cat:")
    assert.strictEqual(resolveStickers(d.text, d.picks, empty).body, body)
  })
})

describe("suggestions", () => {
  it("reads `:na` at the end of the draft", () => {
    assert.deepStrictEqual(stickerQuery("hi :ca"), { query: "ca", start: 3 })
    for (const none of ["hi :c", "10:30", "http://a", ":cat:", "hi :ca "]) assert.isNull(stickerQuery(none))
    assert.deepStrictEqual(stickerCandidates(lib, "ca"), [cat, bigCat])
  })
  it("matches the emoji the draft ends with, whatever its tone or mark", () => {
    const l = { ...lib, packs: [pack([sticker("yes", "👍"), sticker("love", "❤️"), sticker("bow", "🌈")])] }
    assert.deepStrictEqual(
      emojiSuggestions("ok 👍🏽", l)?.stickers.map((s) => s.name),
      ["yes"],
    )
    assert.strictEqual(emojiSuggestions("ok 👍🏽", l)?.start, 3)
    assert.strictEqual(emojiSuggestions("❤", l)?.stickers.length, 1)
    assert.isNull(emojiSuggestions("🏳️‍🌈", l))
    assert.isNull(emojiSuggestions("👍 x", l))
  })
  it("searches by name, emoji and pack name", () => {
    assert.deepStrictEqual(searchStickers(lib, "big cat"), [bigCat])
    assert.deepStrictEqual(searchStickers(lib, "🦁"), [bigCat])
    assert.strictEqual(searchStickers(lib, "zoo").length, 3)
  })
})

describe("stickers in a message", () => {
  const m = (body: string, stickers: ReadonlyArray<MessageSticker>) => ({
    kind: "text" as const,
    ref: null,
    content: null,
    story: null,
    body,
    stickers,
  })
  it("is big only when the sticker is the whole body", () => {
    const b = bigSticker(cat)
    assert.strictEqual(bigStickerOf(m(b.body, b.stickers)), cat)
    assert.isNull(bigStickerOf(m("🐱 hi", b.stickers)))
    assert.isNull(bigStickerOf(m("🐱", [])))
    assert.strictEqual(messageText(m(b.body, b.stickers)), "🐱 Sticker")
    assert.strictEqual(messageText(m("🐱 hi", b.stickers)), "🐱 hi")
  })
  it("cuts a body at its stickers", () => {
    assert.deepStrictEqual(splitStickers(resolve("a :cat: b")), ["a ", cat, " b"])
  })
  it("Markdown gives each sticker its place, and code its emoji", () => {
    const r = resolve("**go :cat:** @ali :family:")
    const [p] = parseMarkdown(r.body, [], r.stickers)
    assert.deepStrictEqual(p, {
      type: "paragraph",
      children: [
        {
          type: "strong",
          children: [
            { type: "text", text: "go " },
            { type: "sticker", index: 0, text: "🐱" },
          ],
        },
        { type: "text", text: " " },
        { type: "mention", handle: "ali" },
        { type: "text", text: " " },
        { type: "sticker", index: 1, text: "👨‍👩‍👧‍👦" },
      ],
    })
    const at = [{ start: 1, end: 3 }]
    assert.deepStrictEqual(parseMarkdown("`🐱`", [], at), [
      { type: "paragraph", children: [{ type: "code", text: "🐱" }] },
    ])
    assert.deepStrictEqual(
      parseMarkdown("https://x.dev/🐱", [], [{ start: 14, end: 16 }]).map((b) => b.type === "paragraph" && b.children),
      [
        [
          {
            type: "link",
            href: "https://x.dev/🐱",
            children: [
              { type: "text", text: "https://x.dev/" },
              { type: "sticker", index: 0, text: "🐱" },
            ],
          },
        ],
      ] as never,
    )
    // A span past the end is dropped, not drawn over other words.
    assert.deepStrictEqual(parseMarkdown("hi", [], [{ start: 1, end: 9 }]), [
      { type: "paragraph", children: [{ type: "text", text: "hi" }] },
    ])
  })
  it("finds a pack's link", () => {
    const id = "sp_00000000-0000-7000-8000-000000000001"
    assert.strictEqual(packLinkIn(`see https://n.dev/stickers/${id}, ok`), id)
    assert.isNull(packLinkIn("https://n.dev/stickers/settings"))
  })
  it("with servers, takes only a link to one of them", () => {
    const id = "sp_00000000-0000-7000-8000-000000000001"
    const other = id.replace(/1$/, "2")
    const servers = ["https://N.dev", ""]
    assert.strictEqual(packLinkIn(`https://n.dev/stickers/${id}`, servers), id)
    assert.isNull(packLinkIn(`https://x.dev/stickers/${id}`, servers))
    assert.isNull(packLinkIn(`https://n.dev.x.dev/stickers/${id}`, servers))
    assert.strictEqual(packLinkIn(`https://x.dev/stickers/${other} https://n.dev/stickers/${id}`, servers), id)
  })
})

describe("making a sticker", () => {
  it("names it from the file", () => {
    assert.strictEqual(stickerNameFrom("Laughing Cat (1).PNG"), "laughing_cat_1")
    assert.strictEqual(stickerNameFrom("قطة.png"), "sticker")
    assert.strictEqual(stickerNameInput("My Cat!-2"), "my_cat_2")
  })
  it("reads how long an animation lasts", () => {
    const frame = (cs: number) => [0x21, 0xf9, 4, 0, cs, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 1, 0]
    const gif = (...delays: ReadonlyArray<number>) =>
      new Uint8Array([...new TextEncoder().encode("GIF89a"), 1, 0, 1, 0, 0, 0, 0, ...delays.flatMap(frame), 0x3b])
    assert.strictEqual(animationMs(gif(10, 20)), 300)
    assert.isNull(animationMs(gif(10)))
    assert.isNull(animationMs(new Uint8Array([1, 2, 3])))
  })
  it("knows a Lottie file", () => {
    assert.deepStrictEqual(lottieSize('{"w":100,"h":50.4,"layers":[]}'), { width: 100, height: 50 })
    assert.isNull(lottieSize('{"name":"package"}'))
    assert.isNull(lottieSize("nope"))
  })
})

describe("refresher", () => {
  const setup = () => {
    const waiting: Array<{ ok: (n: number) => void; fail: () => void }> = []
    let value = 0
    const ask = refresher<number>({
      load: () => new Promise((ok, no) => waiting.push({ ok, fail: () => no(new Error("offline")) })),
      current: () => value,
      apply: (n) => void (value = n),
    })
    const tick = () => new Promise((r) => setTimeout(r, 0))
    return { ask, waiting, tick, get: () => value, set: (n: number) => void (value = n) }
  }
  it("asks while a load is under way make one more after it, never two at once", async () => {
    const r = setup()
    for (let i = 0; i < 5; i++) r.ask()
    assert.strictEqual(r.waiting.length, 1)
    r.waiting[0]!.ok(1)
    await r.tick()
    assert.deepStrictEqual([r.get(), r.waiting.length], [1, 2])
    r.waiting[1]!.ok(2)
    await r.tick()
    assert.deepStrictEqual([r.get(), r.waiting.length], [2, 2])
  })
  it("an answer older than a local change is dropped, and asked for again", async () => {
    const r = setup()
    r.ask()
    r.set(10)
    r.waiting[0]!.ok(1)
    await r.tick()
    assert.deepStrictEqual([r.get(), r.waiting.length], [10, 2])
    r.waiting[1]!.ok(11)
    await r.tick()
    assert.deepStrictEqual([r.get(), r.waiting.length], [11, 2])
  })
  it("a failed load leaves what there is, and the next ask works", async () => {
    const r = setup()
    r.ask()
    r.waiting[0]!.fail()
    await r.tick()
    r.ask()
    r.waiting[1]!.ok(3)
    await r.tick()
    assert.strictEqual(r.get(), 3)
  })
})
