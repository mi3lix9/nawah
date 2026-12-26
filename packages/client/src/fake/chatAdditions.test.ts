import { assert, describe, it } from "@effect/vitest"
import type { LiveEvent, Person } from "@nawah/contracts"
import { afterEach, beforeEach, vi } from "vitest"
import { applyLive } from "../live.ts"
import { emptyStore, type Store } from "../store.ts"
import { FakeDb, FakeError } from "./db.ts"

const T0 = 1_760_000_000_000
const make = () => {
  const d = new FakeDb(() => T0)
  d.delay = 0
  const events: Array<LiveEvent> = []
  d.listen((e) => events.push(e))
  return { d, events }
}
const newcomer = (d: FakeDb, handle: string) => {
  const p = { ...d.people.get("p_omar")!, id: `p_${handle}` as Person["id"], handle, displayName: handle }
  d.people.set(p.id, p)
  d.status.set(p.id, { ...d.status.get("p_omar")!, personId: p.id, presence: "online" })
  return p.id as string
}
let n = 0
const say = (d: FakeDb, conversationId: string, body: string, over: object = {}) =>
  d.send({ conversationId, body, clientId: `c-${n++}`, threadRootId: null, alsoSentToRoom: false, ...over })
const refused = (f: () => unknown) => {
  try {
    f()
  } catch (e) {
    return e instanceof FakeError ? (e.code ?? e.tag) : e
  }
  return "allowed"
}
const load = (d: FakeDb, cid: string): Store => ({
  ...emptyStore,
  me: d.personWithStatus(d.meId),
  home: d.homeRows(),
  conversations: { [cid]: d.conversationInfo(cid) },
  messages: { [cid]: d.list(cid, null, 100) },
  inbox: [...d.inbox],
})

describe("the fake: delete only for me", () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  it("gone from the lists, search, pins and quotes, here and in an app that hears of it", () => {
    const { d, events } = make()
    const cid = d.openChat("p_hussein").id
    say(d, cid, "stays")
    const m = say(d, cid, "secret words")
    const quote = say(d, cid, "see", { replyToId: m.id })
    d.pin(m.id, true, true, false)
    const store = load(d, cid)
    events.length = 0
    d.hide([m.id])
    assert.isFalse(JSON.stringify([d.list(cid, null, 100), d.homeRows(), d.pinned(cid, null)]).includes("secret"))
    assert.deepStrictEqual(d.searchMessages(cid, "secret", 10), [])
    assert.isTrue(d.list(cid, null, 100).find((x) => x.id === quote.id)!.replyTo!.deleted)
    const after = events.reduce((s, e) => applyLive(s, e, { openConversationId: null }), store)
    assert.isFalse(after.messages[cid]!.some((x) => x.id === m.id))
    events.length = 0
    d.reactTo(m.id, "👍", true)
    assert.isFalse(events.some((e) => e._tag === "MessageUpserted"))
  })
  it("a hidden last message gives the row's preview to the one before", () => {
    const { d, events } = make()
    const cid = d.openChat("p_hussein").id
    say(d, cid, "before")
    const last = say(d, cid, "last")
    const store = load(d, cid)
    events.length = 0
    d.hide([last.id])
    const row = events
      .slice(0, 1)
      .reduce((s, e) => applyLive(s, e, { openConversationId: null }), store)
      .home.find((r) => r.type === "conversation" && r.conversation.id === cid)
    assert.strictEqual(row?.type === "conversation" ? row.lastMessage?.body : null, "before")
  })
})

describe("the fake: Chat requests", () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  it("mine to a stranger: one message, no presence, until they accept", () => {
    const { d, events } = make()
    const x = newcomer(d, "stranger")
    const c = d.openChat(x)
    assert.strictEqual(c.request?.to as string, x)
    say(d, c.id, "hello")
    assert.strictEqual(
      refused(() => say(d, c.id, "again")),
      "chat-request-waiting",
    )
    assert.strictEqual(d.personWithStatus(x).status.presence, "offline")
    const store = load(d, c.id)
    events.length = 0
    d.accepted(c.id)
    assert.strictEqual(d.personWithStatus(x).status.presence, "online")
    const after = events.reduce((s, e) => applyLive(s, e, { openConversationId: null }), store)
    assert.isNull(after.conversations[c.id]!.conversation.request)
    say(d, c.id, "again")
    assert.isNull(d.openChat("p_hussein").request)
  })
  it("one to me: react is refused, answering accepts, delete and block take it off my list", () => {
    const { d } = make()
    const listed = (cid: string) => d.homeRows().some((r) => r.type === "conversation" && r.conversation.id === cid)
    const a = d.receiveRequest(newcomer(d, "aaa"), "hi")
    const first = d.list(a.id, null, 10)[0]!
    assert.strictEqual(
      refused(() => d.reactTo(first.id, "👍", true)),
      "chat-request-open",
    )
    say(d, a.id, "hello")
    assert.isNull(d.conversationInfo(a.id).conversation.request)
    const b = d.receiveRequest(newcomer(d, "bbb"), "hi")
    assert.isTrue(listed(b.id))
    d.deleteRequest(b.id)
    assert.isFalse(listed(b.id))
    // Again is fine, as on the server.
    assert.strictEqual(
      refused(() => d.deleteRequest(b.id)),
      "allowed",
    )
    const e = d.receiveRequest(newcomer(d, "eee"), "hi")
    d.addBlock("p_eee")
    assert.isFalse(listed(e.id))
    const f = d.receiveRequest(newcomer(d, "fff"), "hi")
    assert.isNull(d.acceptRequest(f.id).request)
  })
})

describe("the fake: who is known", () => {
  it("a Group I put them into makes me no less a stranger to them; one they joined themselves does", () => {
    const { d } = make()
    const [x, y, z] = [newcomer(d, "xxx"), newcomer(d, "yyy"), newcomer(d, "zzz")]
    const { group } = d.createGroup("Trap", "general", [x])
    d.groupLife.addPeople(group.id, [y])
    assert.isNotNull(d.openChat(x).request)
    assert.isNotNull(d.openChat(y).request)
    d.joinGroup(group.id, z)
    assert.isNull(d.openChat(z).request)
  })
})

describe("the fake: shared items and albums", () => {
  it("lists each kind, and an album loses one item at a time", () => {
    const { d } = make()
    const cid = d.openChat("p_hussein").id
    const photo = () => d.addMedia({ name: "p.png" }, "image/png", 10, "data:,")
    const [a, b] = [photo(), photo()]
    const items = [a, b].map((m) => ({ _tag: "upload" as const, mediaId: m.id }))
    const m = say(d, cid, "", { content: { _tag: "media", items } })
    const link = say(d, cid, "https://nawah.test")
    const ids = (kind: "photos" | "links" | "files") => d.shared(cid, kind, null, 10).map((x) => x.id)
    assert.include(ids("photos"), m.id)
    assert.include(ids("links"), link.id)
    assert.notInclude(ids("files"), m.id)
    const left = d.deleteItem(m.id, a.id)
    assert.strictEqual(left.content?._tag === "media" ? left.content.items.length : 0, 1)
    assert.isNotNull(d.deleteItem(m.id, b.id).deletedAt)
    assert.notInclude(ids("photos"), m.id)
  })
})

describe("the fake: Do not disturb until a time", () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  it("ends by itself and keeps the text; an older app's change keeps the end", () => {
    let t = T0
    const d = new FakeDb(() => t)
    d.setStatus({ text: "Focus" }, true, T0 + 1000)
    assert.strictEqual(d.setStatus({ text: "Focus 2" }, true).dndUntil, T0 + 1000)
    t += 1001
    vi.advanceTimersByTime(1001)
    const s = d.status.get(d.meId)!
    assert.deepStrictEqual([s.dnd, s.dndUntil, s.custom?.text], [false, null, "Focus 2"])
    assert.isNull(d.setStatus(null, true).dndUntil)
  })
})
