import type { LiveEvent, StickerPackId } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { bigSticker, spansOf } from "../stickers.ts"
import { FakeDb } from "./db.ts"

const fresh = () => {
  const db = new FakeDb(() => 1_000)
  db.delay = 0
  const events: Array<LiveEvent> = []
  db.listen((e) => events.push(e))
  const chat = db.homeRows().find((r) => r.type === "conversation" && r.members.people[0]?.person.id === "p_hussein")!
  const chatId = chat.type === "conversation" ? (chat.conversation.id as string) : ""
  const inChat = db.messages.get(chatId)!.flatMap((m) => m.stickers.map((s) => s.sticker))
  const send = (body: string, stickers?: ReturnType<typeof spansOf>) =>
    db.send({ conversationId: chatId, body, stickers, clientId: body, threadRootId: null, alsoSentToRoom: false })
  return { db, events, inChat, send }
}
const draft = { name: "new_one", tags: ["🙂"], soundMediaId: null }

describe("fake stickers", () => {
  it("seeds my packs, an added one, a Group's, a sound and an animated sticker", () => {
    const { db } = fresh()
    const lib = db.stickers.library
    assert.deepStrictEqual(
      lib.packs.map((p) => p.canEdit),
      [true, true, false],
    )
    assert.strictEqual(lib.groupPacks[0]?.owner._tag, "Group")
    assert.strictEqual(lib.saved.length, 1)
    const all = lib.packs.flatMap((p) => p.stickers)
    assert.isTrue(all.some((s) => s.soundMs !== null))
    assert.isTrue(all.some((s) => s.format === "lottie"))
  })
  it("each change says so, and no event carries it", () => {
    const { db, events } = fresh()
    let heard = 0
    const off = db.stickers.listen(() => heard++)
    db.stickers.createPack("New", "private", null)
    assert.deepStrictEqual([heard, events.length], [1, 0])
    off()
    db.stickers.createPack("Newer", "private", null)
    assert.strictEqual(heard, 1)
  })
  it("a tag must be one emoji, as on the server", () => {
    const { db } = fresh()
    const pack = db.stickers.library.packs[0]!
    const file = db.addMedia({ name: "x" }, "image/png", 10, "data:,").id
    for (const tag of ["@everyone", "https://a.b", "😀😀"]) {
      assert.throws(() => db.stickers.add(pack.id, file, { ...draft, tags: [tag] }), /emoji/)
      assert.throws(() => db.stickers.update(pack.stickers[0]!.id, { ...draft, tags: [tag] }), /emoji/)
    }
  })
  it("adds an upload, checks its type, and edits and removes it", () => {
    const { db } = fresh()
    const pack = db.stickers.createPack("New", "private", null)
    const up = (type: string, size = 10) => db.addMedia({ name: "x" }, type, size, "data:,").id
    const s = db.stickers.add(pack.id, up("image/webp"), draft)
    assert.strictEqual(s.format, "image")
    assert.throws(() => db.stickers.add(pack.id, up("image/svg+xml"), draft), /type/)
    assert.throws(() => db.stickers.add(pack.id, up("image/png", 3 * 1024 * 1024), draft), /too big/)
    const long = db.addMedia({ name: "x", durationMs: 6000 }, "audio/webm;codecs=opus", 10, "data:,").id
    assert.throws(() => db.stickers.update(s.id, { ...draft, soundMediaId: long }), /too long/)
    assert.strictEqual(db.stickers.update(s.id, { ...draft, name: "other" }).name, "other")
    db.stickers.remove(s.id)
    assert.strictEqual(db.stickers.pack(pack.id).stickers.length, 0)
  })
  it("a private pack of someone else opens for nobody, but its sticker can be saved and copied", () => {
    const { db, inChat } = fresh()
    const hex = inChat.find((s) => s.name === "thinking_hex")!
    assert.throws(() => db.stickers.pack(hex.packId), /private/)
    assert.throws(() => db.stickers.addPack(hex.packId, true), /private/)
    assert.strictEqual(db.stickers.save(hex.id, true).saved[0]?.id, hex.id)
    const mine = db.stickers.library.packs[0]!
    const { library, created } = db.stickers.copy(hex.id, [mine.id])
    const copied = library.packs[0]!.stickers.at(-1)!
    assert.deepStrictEqual(created, [copied.id])
    assert.notStrictEqual(copied.id, hex.id)
    assert.strictEqual(copied.mediaId, hex.mediaId)
  })
  it("adds and removes a link pack, and refuses an incomplete order", () => {
    const { db, inChat } = fresh()
    const jelly = inChat.find((s) => s.name === "wow_jelly")!
    assert.strictEqual(db.stickers.addPack(jelly.packId, true).packs.length, 4)
    assert.strictEqual(db.stickers.addPack(jelly.packId, false).packs.length, 3)
    assert.throws(() => db.stickers.reorderPacks([jelly.packId]))
    assert.throws(() => db.stickers.pack("sp_none" as StickerPackId), /sticker pack/)
  })
  it("send and edit keep the spans, and refuse one that isn't over its emoji", () => {
    const { db, send } = fresh()
    const [a, b] = db.stickers.library.packs[0]!.stickers
    const big = bigSticker(a!)
    const m = send(big.body, spansOf(big.stickers))
    assert.deepStrictEqual(m.stickers, big.stickers)
    assert.throws(() => send("hello", spansOf(big.stickers)), /over its own emoji/)
    const edited = bigSticker(b!)
    assert.deepStrictEqual(db.edit(m.id, edited.body, spansOf(edited.stickers)).stickers, edited.stickers)
    // Without `stickers` (an older client) the ones still there stay; [] takes them off.
    assert.strictEqual(db.edit(m.id, `so ${edited.body}`).stickers[0]?.start, 3)
    assert.deepStrictEqual(db.edit(m.id, `so ${edited.body}`, []).stickers, [])
  })
  it("a sticker reaction is a kind of its own beside its emoji", () => {
    const { db, send } = fresh()
    const s = db.stickers.library.packs[0]!.stickers[0]!
    const m = send("hi")
    db.reactTo(m.id, s.tags[0]!, true)
    const both = db.reactTo(m.id, s.tags[0]!, true, s.id)
    assert.deepStrictEqual(
      both.reactions.map((r) => r.sticker?.id ?? null),
      [null, s.id],
    )
    assert.strictEqual(db.reactTo(m.id, s.tags[0]!, false, s.id).reactions.length, 1)
  })
})
