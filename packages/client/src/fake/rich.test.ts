import { assert, describe, it } from "@effect/vitest"
import type { LiveEvent, MediaId, NewContent } from "@nawah/contracts"
import { contentSummary } from "../content.ts"
import { messageText } from "../html.ts"
import { FakeDb, FakeError } from "./db.ts"

const refuses = (f: () => unknown, tag: FakeError["tag"], message?: RegExp) => {
  try {
    f()
  } catch (e) {
    assert.instanceOf(e, FakeError)
    assert.strictEqual((e as FakeError).tag, tag)
    if (message) assert.match((e as FakeError).message, message)
    return
  }
  assert.fail(`expected ${tag}`)
}

const setup = () => {
  const d = new FakeDb(() => 1_760_000_000_000)
  const room = d.groupInfo("g_team").rooms.find((r) => r.room.name === "general")!.room.conversationId as string
  let n = 0
  const send = (content: NewContent | null, body = "") =>
    d.send({
      conversationId: room,
      body,
      content,
      clientId: `client-${++n}`,
      threadRootId: null,
      alsoSentToRoom: false,
    })
  return { d, room, send }
}

const poll = (extra: { multiple?: boolean; anonymous?: boolean } = {}): NewContent => ({
  _tag: "poll",
  poll: {
    question: "Lunch?",
    options: [
      { id: "a" as never, text: "Falafel" },
      { id: "b" as never, text: "Pizza" },
    ],
    multiple: extra.multiple ?? false,
    anonymous: extra.anonymous ?? false,
  },
})

const todo = (othersCanMark: boolean): NewContent => ({
  _tag: "todo",
  todo: {
    title: "Trip",
    items: [
      { id: "i1" as never, text: "Tickets" },
      { id: "i2" as never, text: "Hotel" },
    ],
    othersCanMark,
  },
})

/** Makes a seeded message by someone else a rich one, so "not the author" paths can be reached. */
const byOther = (d: FakeDb, room: string, content: NewContent) => {
  const m = d.messages.get(room)!.find((x) => x.authorId !== d.meId && x.kind === "text")!
  Object.assign(m, { content: d.resolve(content) })
  return m
}

describe("uploads and media content", () => {
  it("keeps an upload and sends it as an album with a caption; the summary uses it", () => {
    const { d, send } = setup()
    const a = d.addMedia({ name: "a.png", width: 4, height: 3 }, "image/png", 10, "blob:a")
    const b = d.addMedia({ name: "b.mp4" }, "video/mp4", 10, "blob:b")
    assert.deepStrictEqual([a.kind, b.kind], ["image", "video"])
    const m = send(
      {
        _tag: "media",
        items: [
          { _tag: "upload", mediaId: a.id },
          { _tag: "upload", mediaId: b.id },
        ],
      },
      "trip",
    )
    assert.strictEqual(m.content?._tag, "media")
    assert.strictEqual(messageText(m), contentSummary(m.content!, "trip"))
    assert.strictEqual(messageText(m), "📷 2 items trip")
  })

  it("refuses an empty message, unknown uploads, mixed albums, a crowded voice message and a huge file", () => {
    const { d, send } = setup()
    refuses(() => send(null, ""), "Invalid")
    refuses(
      () => send({ _tag: "media", items: [{ _tag: "upload", mediaId: "md_x" as MediaId }] }),
      "Invalid",
      /Unknown upload/,
    )
    const img = d.addMedia({ name: "a.png" }, "image/png", 1, "blob:a")
    const file = d.addMedia({ name: "r.pdf" }, "application/pdf", 1, "blob:r")
    const voice = d.addMedia({ name: "v.webm", kind: "voice" }, "audio/webm", 1, "blob:v")
    const up = (...ms: Array<{ id: MediaId }>): NewContent => ({
      _tag: "media",
      items: ms.map((m) => ({ _tag: "upload", mediaId: m.id })),
    })
    refuses(() => send(up(img, file)), "Invalid", /can't be sent with files/)
    refuses(() => send(up(voice, voice)), "Invalid", /alone/)
    refuses(() => d.addMedia({ name: "big" }, "video/mp4", 100 * 1024 * 1024 + 1, "blob:x"), "Invalid", /too big/)
    refuses(
      () => send({ _tag: "contact", contact: { name: "N", phone: null, email: null, memberId: null } }),
      "Invalid",
    )
  })

  it("edits only the caption, and empties content on delete", () => {
    const { d, send } = setup()
    const a = d.addMedia({ name: "a.png" }, "image/png", 1, "blob:a")
    const m = send({ _tag: "media", items: [{ _tag: "upload", mediaId: a.id }] }, "cap")
    const edited = d.edit(m.id, "")
    assert.strictEqual(edited.body, "")
    assert.strictEqual(edited.content?._tag, "media")
    d.delete(m.id)
    const gone = d.find(m.id)!
    assert.deepStrictEqual([gone.body, gone.content], ["", null])
    const text = send(null, "plain")
    refuses(() => d.edit(text.id, ""), "Invalid")
  })

  it("forwards the same media ids", () => {
    const { d, send } = setup()
    const a = d.addMedia({ name: "a.png" }, "image/png", 1, "blob:a")
    const m = send({ _tag: "media", items: [{ _tag: "upload", mediaId: a.id }] })
    const other = d.groupInfo("g_team").rooms.find((r) => r.room.name !== "general")!.room.conversationId
    const [copy] = d.forward({ messageIds: [m.id], toConversationId: other, hideSender: true, clientId: "fwd-00001" })
    assert.deepStrictEqual(copy!.content, m.content)
  })
})

describe("polls", () => {
  it("votes replace mine, per reader; a multiple poll takes several; anonymous hides who", () => {
    const { d, send } = setup()
    const events: Array<LiveEvent> = []
    d.listen((e) => events.push(e))
    const p = send(poll())
    let c = d.vote(p.id, ["a" as never]).content
    assert.strictEqual(c?._tag === "poll" && c.mine[0], "a")
    c = d.vote(p.id, ["b" as never]).content
    if (c?._tag !== "poll") throw new Error("poll")
    assert.deepStrictEqual([c.tallies[0]!.count, c.tallies[1]!.count, c.voters], [0, 1, 1])
    assert.deepStrictEqual(c.tallies[1]!.memberIds, [d.meId as never])
    assert.isTrue(events.some((e) => e._tag === "MessageUpserted" && e.message.content?._tag === "poll"))
    refuses(() => d.vote(p.id, ["a" as never, "b" as never]), "Invalid", /one option/)
    refuses(() => d.vote(p.id, ["zzz" as never]), "Invalid", /Unknown option/)
    const m = send(poll({ multiple: true, anonymous: true }))
    const mc = d.vote(m.id, ["a" as never, "b" as never]).content
    if (mc?._tag !== "poll") throw new Error("poll")
    assert.deepStrictEqual([mc.mine.length, mc.tallies[0]!.memberIds.length, mc.tallies[0]!.count], [2, 0, 1])
    const taken = d.vote(m.id, []).content
    assert.strictEqual(taken?._tag === "poll" && taken.voters, 0)
  })

  it("closing is the author's, stops votes, and a delete removes votes", () => {
    const { d, room, send } = setup()
    const p = send(poll())
    d.vote(p.id, ["a" as never])
    const closed = d.closePoll(p.id).content
    assert.isTrue(closed?._tag === "poll" && closed.closed)
    refuses(() => d.vote(p.id, ["b" as never]), "Invalid", /closed/)
    const other = byOther(d, room, poll())
    refuses(() => d.closePoll(other.id), "Forbidden")
    d.delete(p.id)
    refuses(() => d.vote(p.id, ["a" as never]), "Invalid", /deleted/)
    refuses(() => d.vote("m_nope", []), "NotFound")
    refuses(() => d.vote(send(null, "text").id, []), "Invalid", /no poll/)
  })

  it("a forwarded poll starts without votes", () => {
    const { d, send } = setup()
    const p = send(poll())
    d.vote(p.id, ["a" as never])
    const other = d.groupInfo("g_team").rooms.find((r) => r.room.name !== "general")!.room.conversationId
    const [copy] = d.forward({ messageIds: [p.id], toConversationId: other, hideSender: true, clientId: "fwd-00002" })
    assert.strictEqual(copy!.content?._tag === "poll" && copy!.content.voters, 0)
  })
})

describe("to-do lists", () => {
  it("the author marks; marking again is a no-op that keeps the first marker; unmark removes", () => {
    const { d, send } = setup()
    const t = send(todo(false))
    d.markTodo(t.id, "i1" as never, true)
    const again = d.markTodo(t.id, "i1" as never, true).content
    if (again?._tag !== "todo") throw new Error("todo")
    assert.strictEqual(again.done.length, 1)
    const un = d.markTodo(t.id, "i1" as never, false).content
    assert.strictEqual(un?._tag === "todo" && un.done.length, 0)
    refuses(() => d.markTodo(t.id, "nope" as never, true), "Invalid", /Unknown item/)
  })

  it("others may mark only when the list allows it", () => {
    const { d, room } = setup()
    refuses(() => d.markTodo(byOther(d, room, todo(false)).id, "i1" as never, true), "Forbidden")
    const open = d.messages.get(room)!.filter((x) => x.authorId !== d.meId && x.kind === "text")[1]!
    Object.assign(open, { content: d.resolve(todo(true)) })
    const c = d.markTodo(open.id, "i1" as never, true).content
    assert.strictEqual(c?._tag === "todo" && c.done[0]!.by, d.meId as never)
  })
})
