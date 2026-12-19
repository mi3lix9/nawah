import { type LiveEvent, MAX_PINNED } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { emptyDraft } from "../folders.ts"
import { FakeDb } from "./db.ts"

const fresh = () => {
  const db = new FakeDb(() => 1_000)
  db.delay = 0
  const events: Array<LiveEvent> = []
  db.listen((e) => events.push(e))
  return { db, events }
}

describe("fake folders", () => {
  it("seeds three folders (one of channels), a pin and a muted Group", () => {
    const { db } = fresh()
    assert.deepStrictEqual(
      db.folders.state.folders.map((f) => f.name),
      ["Work", "Family", "Tech"],
    )
    assert.strictEqual(db.folders.state.pinned.length, 1)
    const book = db.homeRows().find((r) => r.type === "group" && r.group.id === "g_trip")
    assert.isNotNull(book?.mutedUntil)
  })
  it("create, setChat, delete push FoldersChanged", () => {
    const { db, events } = fresh()
    const chat = { _tag: "Group" as const, id: "g_team" as never }
    const f = db.folders.create({ ...emptyDraft("Team"), include: [chat] })
    const out = db.folders.setChat(f.id, chat, false)
    assert.deepStrictEqual(out.include, [])
    assert.deepStrictEqual(out.exclude, [chat])
    db.folders.remove(f.id)
    assert.strictEqual(events.filter((e) => e._tag === "FoldersChanged").length, 3)
  })
  it("refuses a chat I can't see and a 6th All-chats pin", () => {
    const { db } = fresh()
    assert.throws(() =>
      db.folders.create({ ...emptyDraft("X"), include: [{ _tag: "Conversation", id: "c_nope" as never }] }),
    )
    const refs = db
      .homeRows()
      .map((r) =>
        r.type === "group"
          ? { _tag: "Group" as const, id: r.group.id }
          : { _tag: "Conversation" as const, id: r.conversation.id },
      )
    assert.isAbove(refs.length, MAX_PINNED)
    db.folders.pinned = []
    refs.slice(0, MAX_PINNED).forEach((c) => db.folders.pin(null, c, true))
    assert.throws(() => db.folders.pin(null, refs[MAX_PINNED]!, true))
  })
  it("mute pushes the row with mutedUntil; unmute clears it", () => {
    const { db, events } = fresh()
    const chat = { _tag: "Group" as const, id: "g_team" as never }
    db.folders.mute(chat, 5_000)
    const last = events.at(-1)
    assert.strictEqual(last?._tag === "HomeRowUpserted" ? last.row.mutedUntil : -1, 5_000)
    db.folders.mute(chat, null)
    const after = events.at(-1)
    assert.strictEqual(after?._tag === "HomeRowUpserted" ? after.row.mutedUntil : -1, null)
  })
})
