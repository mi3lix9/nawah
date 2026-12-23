import { assert, describe, it } from "@effect/vitest"
import {
  type ConversationId,
  type HomeRow,
  type NowLine,
  type PrivateContent,
  type PrivateMessage,
  type ReadingItem,
  ServerInfo,
} from "@nawah/contracts"
import { Schema } from "effect"
import { FakeDb } from "./fake/db.ts"
import { applyLive } from "./live.ts"
import { unreadConversations } from "./select.ts"
import { emptyStore, NO_SUMMARIES, type Store } from "./store.ts"
import {
  applySummary,
  askProblem,
  choicesWith,
  linesToCheck,
  nowLineOf,
  placePrivate,
  privateMessagesOf,
  sourcePlace,
  summariesOn,
  withGroupSetting,
  groupSettingOf,
  withMySummaries,
  withNowLines,
  withPrivateMessages,
  withSummariesRule,
} from "./summaries.ts"

const ctx = { openConversationId: null }
const db = new FakeDb(() => 1_760_000_000_000)
const row = (find: (r: HomeRow) => boolean) => db.homeRows().find(find)!
const omarRow = row((r) => r.type === "conversation" && r.members.people[0]?.person.id === "p_omar")
const productRow = row((r) => r.type === "group" && r.group.id === "g_product")
const teamRow = row((r) => r.type === "group" && r.group.id === "g_team")
const omar = omarRow.type === "conversation" ? omarRow.conversation.id : ("" as ConversationId)
const product = (productRow.type === "group" && productRow.singleRoomConversationId) as ConversationId
const roomIn = (groupId: string, name: string) =>
  [...db.rooms.values()].find((r) => r.groupId === groupId && r.name === name)!.conversationId

/** Signed in, with these conversations loaded and summaries on. */
const storeWith = (...loaded: ReadonlyArray<string>): Store =>
  withSummariesRule(
    {
      ...emptyStore,
      me: db.personWithStatus(db.meId),
      home: db.homeRows(),
      messages: Object.fromEntries(loaded.map((c) => [c, db.list(c, null, 100)])),
      conversations: Object.fromEntries(loaded.map((c) => [c, db.conversationInfo(c)])),
    },
    "on",
  )
const line = (conversationId: string, throughSeq: number, needsMe = false): NowLine => ({
  conversationId: conversationId as ConversationId,
  text: `line of ${conversationId}`,
  throughSeq,
  needsMe,
  due: null,
})
const item = { id: "ri_1", title: "Login fix", messageId: "m_4" } as unknown as ReadingItem
const answer: PrivateContent = { _tag: "answer", question: "?", answer: null, sources: [], failed: false }
const topics: PrivateContent = { _tag: "topics", items: [item], unread: 40 }
const pm = (id: string, afterSeq: number, content: PrivateContent = answer, createdAt = 1): PrivateMessage =>
  ({ id, conversationId: product, botId: "b_team", afterSeq, content, createdAt }) as unknown as PrivateMessage
const ids = (list: ReadonlyArray<PrivateMessage> | undefined) => (list ?? []).map((p) => p.id as string)
const lastSeq = (c: string) => db.list(c, null, 1)[0]!.seq

describe("summaries rule", () => {
  it("is off until the server said otherwise, whatever the assumed rules are", () => {
    assert.strictEqual(emptyStore.server.rules.summaries, "on")
    assert.isFalse(summariesOn(emptyStore))
  })
  it("a server with rules but no summaries key reads as off", () => {
    const info = Schema.decodeUnknownSync(ServerInfo)({ app: "nawah", name: null, rules: { mode: "open" } })
    assert.strictEqual(info.rules.summaries, "off")
  })
  it("off forgets everything, and a late event changes nothing", () => {
    const on = withNowLines(storeWith(), [line(omar, 9)])
    const off = withSummariesRule(on, "off")
    assert.strictEqual(off.summaries, NO_SUMMARIES)
    assert.strictEqual(applySummary(off, { _tag: "PrivateMessageUpserted", message: pm("a", 1) }), off)
    assert.strictEqual(withNowLines(off, [line(omar, 9)]), off)
  })
})

describe("nowLineOf", () => {
  it("a Chat shows its line until a newer message arrives", () => {
    const seq = lastSeq(omar)
    const s = withNowLines(storeWith(), [line(omar, seq)])
    assert.strictEqual(nowLineOf(s, omarRow)?.text, `line of ${omar}`)
    assert.isNull(nowLineOf(withNowLines(s, [line(omar, seq - 1)]), omarRow))
    assert.isNull(nowLineOf(s, productRow))
  })
  it("a live message ends it, in a Chat and in a Group's room", () => {
    const s = withNowLines(storeWith(product), [line(omar, lastSeq(omar)), line(product, lastSeq(product))])
    const newer = (c: string) => ({ ...db.list(c, null, 1)[0]!, id: "m_new" as never, seq: lastSeq(c) + 1 })
    assert.isNotNull(nowLineOf(s, productRow))
    const next = [omar, product].reduce((x, c) => applyLive(x, { _tag: "MessageUpserted", message: newer(c) }, ctx), s)
    assert.isNull(
      nowLineOf(
        next,
        next.home.find((r) => r.type === "group" && r.group.id === "g_product")!,
      ),
    )
    assert.isNull(
      nowLineOf(
        next,
        next.home.find((r) => r.type === "conversation" && r.conversation.id === omar)!,
      ),
    )
  })
  it("in a Group too, a Bot that waits for my OK comes before the line", () => {
    const s = withNowLines(storeWith(product), [line(product, 999, true)])
    assert.isNotNull(nowLineOf(s, productRow))
    const waits = {
      id: "a_1",
      botId: "b_atlas",
      groupId: "g_product",
      conversationId: product,
      state: "pending",
    }
    const bots = [{ bot: db.bots.get("b_atlas")! }] as unknown as Store["bots"]
    assert.isNull(nowLineOf({ ...s, bots, approvals: { a_1: waits as never } }, productRow))
  })
  it("typing is newer than any line", () => {
    const s = withNowLines(storeWith(), [line(omar, lastSeq(omar))])
    assert.isNull(nowLineOf({ ...s, typing: { [omar]: { p_omar: 1 } } }, omarRow))
  })
  it("a room that isn't loaded can't vouch for its line: it stays hidden and is asked for", () => {
    const s = withNowLines(storeWith(), [line(product, 999), line(omar, 999)])
    assert.isNull(nowLineOf(s, productRow))
    assert.deepStrictEqual(linesToCheck(s), [product])
    // Loaded ones too: after a reconnect what is cached may be behind (the follower asks once per connection).
    assert.deepStrictEqual(linesToCheck(withNowLines(storeWith(product), [line(product, 999)])), [product])
  })
  it("a Group with several rooms: where someone waits on me, else only the room written in last", () => {
    const [general, design, news] = [roomIn("g_team", "general"), roomIn("g_team", "design"), roomIn("g_team", "news")]
    const at = (c: string) => Math.max(...db.list(c, null, 100).map((m) => Math.max(m.createdAt, m.lastReplyAt ?? 0)))
    const [last, other] = at(general) > at(design) ? [general, design] : [design, general]
    const base = storeWith(general, design)
    const group = { ...teamRow, lastActivityAt: at(last) } as HomeRow
    const s = withNowLines(base, [line(design, 999), line(general, 999)])
    assert.strictEqual(nowLineOf(s, group)?.conversationId, last)
    // Only a quieter room has a line: today's preview.
    assert.isNull(nowLineOf(withNowLines(base, [line(other, 999)]), group))
    // A room without a line, not even loaded, was written in since.
    assert.isNull(nowLineOf(s, { ...group, lastActivityAt: at(last) + 1 } as HomeRow))
    // Loaded, but the row doesn't know yet.
    const later = { ...db.list(news, null, 1)[0]!, createdAt: at(last) + 1 }
    const messages = { ...s.messages, [news]: [later] }
    const conversations = { ...s.conversations, [news]: db.conversationInfo(news) }
    assert.isNull(nowLineOf({ ...s, messages, conversations }, group))
    // Someone waits on me: whatever else is newer.
    const waits = withNowLines(s, [line(other, 999, true), line(last, 999)])
    assert.strictEqual(nowLineOf(waits, group)?.conversationId, other)
    assert.strictEqual(nowLineOf(waits, { ...group, lastActivityAt: at(last) + 1 } as HomeRow)?.conversationId, other)
    const mine = { groupId: "g_team", nowLine: false } as never
    assert.isNull(nowLineOf(withMySummaries(waits, "g_team", mine), group))
  })
})

describe("private messages in the store", () => {
  it("events upsert by id in timeline order and remove", () => {
    let s = withPrivateMessages(storeWith(), product, [pm("b", 9)])
    s = applySummary(s, { _tag: "PrivateMessageUpserted", message: pm("a", 3) })
    s = applySummary(s, { _tag: "PrivateMessageUpserted", message: pm("b", 9, topics) })
    assert.deepStrictEqual(ids(privateMessagesOf(s, product)), ["a", "b"])
    assert.strictEqual(privateMessagesOf(s, product)[1]!.content._tag, "topics")
    s = applySummary(s, { _tag: "PrivateMessageRemoved", id: "a" as never, conversationId: product })
    assert.deepStrictEqual(ids(privateMessagesOf(s, product)), ["b"])
  })
  it("never count as unread, and never join the messages", () => {
    const s = storeWith(product)
    const next = applySummary(s, { _tag: "PrivateMessageUpserted", message: pm("a", 3) })
    assert.strictEqual(unreadConversations(next, 0), unreadConversations(s, 0))
    assert.strictEqual(next.home, s.home)
    assert.strictEqual(next.messages, s.messages)
  })
  it("losing the room, or the Group, takes them along", () => {
    let s = withNowLines(storeWith(product), [line(product, 9)])
    s = withMySummaries(withPrivateMessages(s, product, [pm("a", 3)]), "g_product", null)
    const room = applyLive(s, { _tag: "HomeRowRemoved", conversationId: product, groupId: null }, ctx)
    assert.isUndefined(room.summaries.privateMessages[product])
    assert.isUndefined(room.summaries.nowLines[product])
    const group = applyLive(s, { _tag: "HomeRowRemoved", conversationId: null, groupId: "g_product" as never }, ctx)
    assert.isUndefined(group.summaries.privateMessages[product])
    assert.isFalse("g_product" in group.summaries.mine)
  })
  it("Changed counts per area, for screens to load again", () => {
    const e = { _tag: "Changed", what: "reads-for-me" } as const
    assert.strictEqual(applySummary(applySummary(storeWith(), e), e).summaries.changes["reads-for-me"], 2)
  })
})

describe("placePrivate", () => {
  const shown = [2, 5, 6, 9].map((seq) => ({ id: `m${seq}` as never, seq }))
  it("above the first message after its place, or at the end", () => {
    const at = placePrivate(shown, [pm("a", 2), pm("b", 4), pm("c", 9)])
    assert.deepStrictEqual(ids(at.above.get("m5")), ["a", "b"])
    assert.deepStrictEqual(ids(at.end), ["c"])
  })
  it("its messages not loaded yet: at the top, so it isn't lost", () => {
    assert.deepStrictEqual(ids(placePrivate(shown, [pm("a", 0)]).above.get("m2")), ["a"])
    // Older messages aren't loaded yet: its place may be among them.
    const waiting = placePrivate(shown, [pm("a", 0), pm("b", 4)], null, true)
    assert.deepStrictEqual(
      [...waiting.above.values()].flat().map((m) => m.id as string),
      ["b"],
    )
  })
  it("this visit's topics sit at the divider, past a notice that isn't unread; an older one stays put", () => {
    const divider = { messageId: "m6", readSeq: 2 }
    const at = placePrivate(shown, [pm("old", 1, topics), pm("new", 2, topics)], divider)
    assert.deepStrictEqual(ids(at.above.get("m6")), ["new"])
    assert.deepStrictEqual(ids(at.above.get("m2")), ["old"])
  })
  it("leaves out loose ends and a topics message with nothing left", () => {
    const at = placePrivate(shown, [pm("a", 2, { _tag: "loose-end", item }), pm("b", 2, { ...topics, items: [] })])
    assert.strictEqual(at.above.size + at.end.length, 0)
  })
})

describe("sourcePlace", () => {
  const s = storeWith(product)
  const [first] = db.list(product, null, 100)
  const at = (messageId: string, seq: number, threadRootId: string | null = null) =>
    sourcePlace(s, product, { messageId, seq, threadRootId })
  it("here, in a thread, further up, or gone", () => {
    assert.strictEqual(at(first!.id, first!.seq), "here")
    assert.strictEqual(at("m_reply", 20, first!.id), "thread")
    assert.strictEqual(at("m_old", first!.seq - 1), "older")
    assert.strictEqual(at("m_deleted", first!.seq + 1), "gone")
    assert.strictEqual(sourcePlace(storeWith(), product, { messageId: "m", seq: 9, threadRootId: null }), "older")
  })
})

describe("settings", () => {
  it("asking: the Bot that reads the Group, with follow-ups on; my own Bot in a Chat; nobody while off", () => {
    const s = storeWith(product, omar)
    const team = { conversationId: product as string, botId: "b_team" }
    const own = { conversationId: omar as string, botId: "b_atlas" }
    const mine = (botId: string, followUps: boolean) =>
      withMySummaries(s, "g_product", { groupId: "g_product", botId, followUps } as never)
    assert.strictEqual(askProblem(s, team), "changed")
    assert.isNull(askProblem(mine("b_team", true), team))
    assert.strictEqual(askProblem(mine("b_team", false), team), "off")
    assert.strictEqual(askProblem(mine("b_atlas", true), team), "changed")
    assert.isNull(askProblem(s, own))
    assert.strictEqual(askProblem(withSummariesRule(s, "off"), own), "off")
  })
  it("one Group's answer replaces only that Group", () => {
    const g = (groupId: string, enabled: boolean) => ({ botId: "b_atlas", groupId, enabled }) as never
    let s = withGroupSetting(storeWith(), g("g_team", true))
    s = withGroupSetting(withGroupSetting(s, g("g_family", false)), g("g_team", false))
    assert.isFalse(groupSettingOf(s, "b_atlas", "g_team")?.enabled)
    assert.isDefined(groupSettingOf(s, "b_atlas", "g_family"))
    assert.isUndefined(groupSettingOf(s, "b_team", "g_team"))
  })
  it("a picker keeps the number in use among its choices", () => {
    assert.deepStrictEqual(choicesWith([10, 30], 25), [10, 25, 30])
    assert.deepStrictEqual(choicesWith([10, 30], 30), [10, 30])
  })
})
