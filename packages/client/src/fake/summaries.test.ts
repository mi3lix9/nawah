import { assert, describe, it } from "@effect/vitest"
import { MAX_ASK_LENGTH, OPEN_RULES, type SummaryEvent, SummaryRpcs, type SummariesRule } from "@nawah/contracts"
import { Effect, Stream } from "effect"
import { type ApiTag, type ClientFailure, NawahClient } from "../NawahClient.ts"
import { layerFake } from "./backend.ts"
import { FakeDb, FakeError } from "./db.ts"

const fresh = (summaries: SummariesRule = "on") => {
  const db = new FakeDb(() => Date.UTC(2026, 11, 23, 6, 0), { rules: { ...OPEN_RULES, summaries } })
  db.delay = 0
  const events: Array<SummaryEvent> = []
  db.summaries.listen((e) => events.push(e))
  const room = (groupId: string, name = "general") =>
    [...db.rooms.values()].find((r) => r.groupId === groupId && r.name === name)!.conversationId as string
  const dm = (personId: string) =>
    [...db.conversations.values()].find((c) => c.kind === "chat" && db.participants.get(c.id)?.has(personId))!
      .id as string
  let asks = 0
  const readerIn = (conversationId: string) => (conversationId === room("g_product") ? "b_team" : "b_atlas")
  /** Asks the Bot that reads there, as a new question each time. */
  const ask = (conversationId: string, text: string, botId?: string) =>
    db.summaries.ask(conversationId, botId ?? readerIn(conversationId), `q${asks++}`, text)
  return { db, s: db.summaries, events, product: room("g_product"), team: room("g_team"), dm, room, ask }
}
const refuses = (f: () => unknown, tag: FakeError["tag"]) => {
  try {
    f()
  } catch (e) {
    assert.strictEqual((e as FakeError).tag, tag)
    return
  }
  assert.fail(`expected ${tag}`)
}
const settle = () => new Promise((r) => setTimeout(r, 10))
const promote = (db: FakeDb, groupId: string) => {
  const at = db.members.findIndex((m) => m.groupId === groupId && m.memberId === db.meId)
  db.roleBook.rolesOf(groupId)
  const admin = db.roleBook.rolesOf(groupId).find((r) => r.name === "Admin")!
  db.members[at] = { ...db.members[at]!, role: "admin", roleIds: [admin.id] }
}

describe("fake summaries: topics", () => {
  it("30 or more unread: opening makes one topics message at the read mark, naming what waits on me", () => {
    const { db, s, product } = fresh()
    const read = db.conversationInfo(product).lastReadSeq
    const [m, ...rest] = s.list(product)
    assert.strictEqual(rest.length, 0)
    assert.strictEqual(m!.afterSeq, read)
    assert.strictEqual(m!.ownerName, "Omar Haddad")
    if (m!.content._tag !== "topics") return assert.fail("topics")
    assert.strictEqual(m!.content.unread, 47)
    assert.deepStrictEqual(
      m!.content.items.map((i) => [i.kind, i.mine]),
      [
        ["needs", true],
        ["decided", false],
        ["coming", false],
      ],
    )
    assert.strictEqual(s.list(product)[0]!.id, m!.id)
  })
  it("fewer unread, or topics turned off: none", () => {
    const { s, product, team } = fresh()
    assert.deepStrictEqual(s.list(team), [])
    s.setMine("g_product", { topics: false })
    assert.deepStrictEqual(s.list(product), [])
  })
  it("closed is gone for good", () => {
    const { s, events, product } = fresh()
    const m = s.list(product)[0]!
    s.close(m.id)
    assert.strictEqual(events.at(-1)?._tag, "PrivateMessageRemoved")
    assert.deepStrictEqual(s.list(product), [])
    refuses(() => s.close(m.id), "NotFound")
  })
  it("editing or deleting a source removes its item", () => {
    const { db, s, product } = fresh()
    const m = s.list(product)[0]!
    if (m.content._tag !== "topics") return assert.fail("topics")
    const source = db.find(m.content.items[0]!.messageId)!
    db.replace({ ...source, body: "", deletedAt: db.now() })
    const after = s.list(product)[0]!
    assert.strictEqual(after.content._tag === "topics" ? after.content.items.length : -1, 2)
  })
  it("a conversation I'm not in is refused", () => {
    const { db, s, product, ask } = fresh()
    s.list(product)
    db.leave("g_product")
    refuses(() => s.list(product), "Forbidden")
    refuses(() => ask(product, "What?"), "Forbidden")
    assert.notInclude(
      s.nowLines().map((l) => l.conversationId as string),
      product,
    )
  })
})

describe("fake summaries: follow-ups", () => {
  it("waits, then answers with its sources; none of it is a message", async () => {
    const { db, s, events, product, ask } = fresh()
    const before = db.messages.get(product)!.length
    const asked = ask(product, " What broke the login? ")
    assert.deepInclude(asked.content, { _tag: "answer", question: "What broke the login?", answer: null })
    await settle()
    const e = events.at(-1)!
    if (e._tag !== "PrivateMessageUpserted" || e.message.content._tag !== "answer") return assert.fail("answer")
    assert.include(e.message.content.answer, "token")
    assert.strictEqual(e.message.content.sources.length, 2)
    assert.strictEqual(db.messages.get(product)!.length, before)
    assert.strictEqual(db.searchMessages(product, "What broke the login", 10).length, 0)
  })
  it("can fail, and works when asked again; closing while it waits drops the answer", async () => {
    const { s, product, ask } = fresh()
    const last = () => {
      const answers = s.list(product).flatMap((p) => (p.content._tag === "answer" ? [p.content] : []))
      return answers.at(-1)!
    }
    ask(product, "please fail")
    await settle()
    assert.isTrue(last().failed)
    ask(product, "please fail")
    await settle()
    assert.isFalse(last().failed)
    const n = s.list(product).length
    s.close(ask(product, "never mind").id)
    await settle()
    assert.strictEqual(s.list(product).length, n)
  })
  it("refuses an empty or too long question, a chat no Bot reads, and follow-ups turned off", () => {
    const { s, product, team, dm, ask } = fresh()
    refuses(() => ask(product, "  "), "Invalid")
    refuses(() => ask(product, "x".repeat(MAX_ASK_LENGTH + 1)), "Invalid")
    refuses(() => ask(dm("p_mama"), "What?"), "Invalid")
    s.setGroupSettings("b_atlas", "g_team", { followUps: false })
    refuses(() => ask(team, "What?"), "Invalid")
  })
  it("goes only to the Bot it was written to, and the same clientId asks nothing twice", async () => {
    const { db, s, product, ask } = fresh()
    refuses(() => ask(product, "What?", "b_atlas"), "Invalid")
    const first = db.summaries.ask(product, "b_team", "same", "What?")
    await settle()
    const again = db.summaries.ask(product, "b_team", "same", "What?")
    assert.strictEqual(again.id, first.id)
    assert.isTrue(again.content._tag === "answer" && again.content.answer !== null)
    s.close(first.id)
    refuses(() => db.summaries.ask(product, "b_team", "same", "What?"), "Conflict")
  })
  it("items and sources say where their message is, a thread's reply too", async () => {
    const { db, s, product, ask } = fresh()
    const root = db.messages.get(product)![0]!
    const input = { conversationId: product, authorId: "p_omar", body: "In a thread", threadRootId: root.id }
    const reply = db.insertMessage(input)
    s.read(product, "b_team", { text: "x", needsMe: false, due: null }, [
      { kind: "fyi", title: "Login", text: "", from: "In a thread" },
    ])
    ask(product, "login?")
    await settle()
    const [c] = s.list(product).flatMap((p) => (p.content._tag === "answer" ? [p.content] : []))
    assert.deepInclude(c!.sources[0], { messageId: reply.id, seq: reply.seq, threadRootId: root.id })
  })
})

describe("fake summaries: a Group's settings", () => {
  it("off by default, one entry per Group of the Bot, the owner's alone", () => {
    const { s } = fresh()
    const coder = s.groupSettings("b_coder")
    assert.deepStrictEqual(
      coder.map((g) => [g.groupId as string, g.enabled, g.minMessages, g.perDay]),
      [["g_team", false, 30, 10]],
    )
    refuses(() => s.groupSettings("b_team"), "Forbidden")
    refuses(() => s.setGroupSettings("b_team", "g_product", { enabled: false }), "Forbidden")
    refuses(() => s.setGroupSettings("b_atlas", "g_product", { enabled: true }), "Invalid")
    refuses(() => s.setGroupSettings("b_atlas", "g_team", { minMessages: 9 }), "Invalid")
    refuses(() => s.setGroupSettings("b_atlas", "g_team", { perDay: 49 }), "Invalid")
  })
  it("one Bot reads per Group: the other has to be off first", () => {
    const { s } = fresh()
    refuses(() => s.setGroupSettings("b_coder", "g_team", { enabled: true }), "Conflict")
    s.setGroupSettings("b_atlas", "g_team", { enabled: false })
    assert.isNull(s.mine("g_team"))
    s.setGroupSettings("b_coder", "g_team", { enabled: true })
    assert.strictEqual(s.mine("g_team")?.botName, "Coder")
  })
  it("turning off deletes what was read there", () => {
    const { s, events, team, ask } = fresh()
    ask(team, "What?")
    s.setGroupSettings("b_atlas", "g_team", { enabled: false })
    assert.isTrue(events.some((e) => e._tag === "NowLineChanged" && e.conversationId === team && e.line === null))
    assert.isTrue(events.some((e) => e._tag === "PrivateMessageRemoved"))
    assert.deepStrictEqual(s.list(team), [])
  })
  it("an admin may turn it off, never on; then the owner can't either", () => {
    const { db, s, product, ask } = fresh()
    refuses(() => s.setGroupSettings("b_team", "g_product", { adminOff: true }), "Forbidden")
    promote(db, "g_product")
    refuses(() => s.setGroupSettings("b_team", "g_product", { enabled: true }), "Forbidden")
    assert.isTrue(s.setGroupSettings("b_team", "g_product", { adminOff: true }).adminOff)
    assert.isNull(s.mine("g_product"))
    refuses(() => ask(product, "What?"), "Invalid")
    s.setGroupSettings("b_atlas", "g_team", { enabled: false, adminOff: true })
    refuses(() => s.setGroupSettings("b_atlas", "g_team", { enabled: true }), "Forbidden")
  })
  it("joining a Group that a Bot reads says so", () => {
    const { db, events } = fresh()
    const row = (groupId: string) => db.emitHomeRow({ _tag: "Group", id: groupId })
    row("g_product")
    assert.strictEqual(events.length, 0)
    db.emit({ _tag: "HomeRowRemoved", conversationId: null, groupId: "g_product" as never })
    row("g_product")
    assert.deepStrictEqual(events, [{ _tag: "Changed", what: "group-settings" }])
  })
  it("a Bot taken out of the Group leaves nothing behind", () => {
    const { db, s, team } = fresh()
    db.removeMember("g_team", "b_atlas")
    assert.isNull(s.mine("g_team"))
    assert.isFalse(s.readings.has(team))
  })
  it("my own choices: the Now line goes and comes back", () => {
    const { s, events, product } = fresh()
    const lines = () => s.nowLines().map((l) => l.conversationId as string)
    assert.include(lines(), product)
    assert.isFalse(s.setMine("g_product", { nowLine: false }).nowLine)
    assert.notInclude(lines(), product)
    s.setMine("g_product", { nowLine: true })
    assert.isTrue(events.some((e) => e._tag === "NowLineChanged" && e.line !== null))
    assert.include(lines(), product)
    refuses(() => s.setMine("g_book", { topics: true }), "Invalid")
  })
})

describe("fake summaries: my own Bot, mute exceptions, the daily story, channels", () => {
  it("Never reads always wins, Groups in a folder are skipped, and an excluded chat loses its line", () => {
    const { s, dm } = fresh()
    const rule = { botId: "b_atlas" as never, reads: [{ _tag: "all-dms" }] as const, never: [] }
    const all = s.setReadsForMe(rule).dms
    const never = [{ _tag: "dm", conversationId: dm("p_omar") as never }] as const
    assert.strictEqual(s.setReadsForMe({ ...rule, never }).dms, all - 1)
    assert.isFalse(s.readings.has(dm("p_omar")))
    const folder = s.setReadsForMe({ ...rule, reads: [{ _tag: "folder", folderId: "fo_family" }] })
    assert.deepStrictEqual([folder.dms, folder.groupsSkipped], [1, 2])
  })
  it("channels: whole or some topics", () => {
    const { s } = fresh()
    const read = (reads: ReadonlyArray<never>, never: ReadonlyArray<never> = []) =>
      s.setReadsForMe({ botId: "b_atlas" as never, reads, never }).channels
    const all = read([{ _tag: "all-channels" }] as never)
    assert.isAbove(all, 1)
    const some = (topicIds: ReadonlyArray<string> | null) =>
      [{ _tag: "channel", channelId: "ch_dev", topicIds }] as never as ReadonlyArray<never>
    assert.strictEqual(read(some(["tips"])), 1)
    assert.strictEqual(read(some(["tips"]), some(["tips"])), 0)
    assert.strictEqual(read([{ _tag: "all-channels" }] as never, some(["tips"])), all)
    assert.strictEqual(read([{ _tag: "all-channels" }] as never, some(null)), all - 1)
  })
  it("only a Bot of mine, only chats of mine", () => {
    const { s, team } = fresh()
    refuses(() => s.setReadsForMe({ botId: "b_team" as never, reads: [], never: [] }), "Forbidden")
    const target = (t: object) => () => s.setReadsForMe({ botId: null, reads: [t as never], never: [] })
    refuses(target({ _tag: "dm", conversationId: team }), "Invalid")
    refuses(target({ _tag: "folder", folderId: "nope" }), "Invalid")
    refuses(target({ _tag: "channel", channelId: "ch_design", topicIds: null }), "Invalid")
    refuses(target({ _tag: "channel", channelId: "ch_dev", topicIds: ["nope"] }), "Invalid")
  })
  it("readers: the other person's Bot, never me, never a Group", () => {
    const { s, dm, team } = fresh()
    assert.deepStrictEqual(s.readers(dm("p_hussein")) as Array<string>, ["p_hussein"])
    assert.deepStrictEqual(s.readers(dm("p_omar")), [])
    assert.deepStrictEqual(s.readers(team), [])
  })
  it("mute exceptions are kept per chat, up to 200 characters", () => {
    const { s } = fresh()
    const chat = { _tag: "Group", id: "g_team" as never } as const
    assert.deepStrictEqual(s.muteExceptions(chat), { chat, mentions: false, aboutMe: false, words: "" })
    s.setMuteExceptions({ chat, mentions: true, aboutMe: false, words: " the demo time changes " })
    assert.strictEqual(s.muteExceptions(chat).words, "the demo time changes")
    refuses(() => s.setMuteExceptions({ chat, mentions: true, aboutMe: false, words: "x".repeat(201) }), "Invalid")
    refuses(() => s.muteExceptions({ _tag: "Group", id: "g_none" as never }), "NotFound")
  })
  it("the daily story has only my items, only Groups I left in, and is none without items", () => {
    const { s } = fresh()
    const story = s.dailyStory()!
    assert.deepStrictEqual(
      story.pages.map((p) => p.kind),
      ["waiting", "today"],
    )
    s.viewDailyStory()
    assert.isTrue(s.dailyStory()!.viewed)
    s.setMine("g_product", { dailyStory: false })
    s.setMine("g_team", { dailyStory: false })
    s.setReadsForMe({ botId: null, reads: [], never: [] })
    assert.isNull(s.dailyStory())
    refuses(() => s.setDailyStorySettings({ morning: null, evening: null, timeZone: "Nowhere/City" }), "Invalid")
  })
  it("channel stories: only topics I follow; an admin deletes", () => {
    const { db, s } = fresh()
    assert.strictEqual(s.channelStories()[0]!.pages.length, 2)
    db.channels.setMembership("ch_dev", "both", ["tips"])
    const story = s.channelStories()[0]!
    assert.strictEqual(story.pages.length, 1)
    assert.isTrue(story.canDelete)
    db.channels.setMembership("ch_dev", "both", ["jobs"])
    assert.deepStrictEqual(s.channelStories(), [])
    db.channels.setMembership("ch_dev", "both", null)
    s.viewChannelStory(story.id)
    assert.isTrue(s.channelStories()[0]!.viewed)
    s.deleteChannelStory(story.id)
    refuses(() => s.deleteChannelStory(story.id), "NotFound")
  })
  it("a Bot's channel settings: its owner, in channels it administers", () => {
    const { s } = fresh()
    assert.deepStrictEqual(
      s.botChannelPlaces("b_atlas").map((p) => p.channelId as string),
      ["ch_dev"],
    )
    assert.isTrue(s.setBotChannelPlace("b_atlas", "ch_dev", { askFirst: true }).askFirst)
    assert.isTrue(s.botChannelPlaces("b_atlas")[0]!.askFirst)
    refuses(() => s.setBotChannelPlace("b_atlas", "ch_tech", { writePosts: true }), "Invalid")
    refuses(() => s.botChannelPlaces("b_team"), "Forbidden")
  })
})

describe("fake summaries: the server's rule", () => {
  it("groups: nobody's own Bot reads for them", () => {
    const { s, dm, product } = fresh("groups")
    refuses(() => s.readsForMe(), "Forbidden")
    const lines = s.nowLines().map((l) => l.conversationId as string)
    assert.include(lines, product)
    assert.notInclude(lines, dm("p_omar"))
  })
  it("off: the service refuses, even past the client's own guard", () => {
    const { s, product } = fresh("off")
    refuses(() => s.nowLines(), "Forbidden")
    refuses(() => s.list(product), "Forbidden")
    refuses(() => s.dailyStory(), "Forbidden")
  })
  it.effect("off: the client has an empty stream and sends no SummaryRpcs call at all", () =>
    Effect.gen(function* () {
      const client = yield* NawahClient
      assert.deepStrictEqual(yield* Stream.runCollect(client.summaries), [])
      const call = client.call as (tag: ApiTag, payload: never) => Effect.Effect<unknown, ClientFailure>
      for (const tag of SummaryRpcs.requests.keys())
        // What passes a mute works without summaries.
        if (tag !== "summaries.subscribe" && !tag.startsWith("muteExceptions."))
          assert.strictEqual((yield* Effect.flip(call(tag as ApiTag, {} as never)))._tag, "ServerOutdated")
      assert.strictEqual((yield* client.call("me.get", {})).person.id, "p_ali")
    }).pipe(Effect.provide(layerFake(fresh("off").db))),
  )
})

describe("fake summaries through the client", () => {
  it.effect("every RPC of the group answers what its schema says", () => {
    const { db, product, dm } = fresh()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const conversationId = product as never
      const groupId = "g_team" as never
      const botId = "b_atlas" as never
      const chat = { _tag: "Group", id: groupId } as const
      assert.strictEqual((yield* call("summaries.nowLines", {})).length, 3)
      const asked = { conversationId, botId: "b_team" as never, clientId: "q", text: "Why?" }
      const [topics] = yield* call("privateMessages.list", { conversationId })
      yield* call("privateMessages.close", { id: topics!.id })
      assert.strictEqual((yield* call("privateMessages.ask", asked)).content._tag, "answer")
      assert.isAbove((yield* call("summaries.groupSettings", { botId })).length, 0)
      const set = yield* call("summaries.setGroupSettings", { botId, groupId, patch: { perDay: 5 } })
      assert.deepInclude(set, { perDay: 5, minMessages: 10, enabled: true })
      assert.strictEqual((yield* call("summaries.mine", { groupId }))?.botName, "Atlas")
      assert.isNull(yield* call("summaries.mine", { groupId: "g_book" as never }))
      assert.isFalse((yield* call("summaries.setMine", { groupId, patch: { topics: false } })).topics)
      const { botId: mine, reads, never } = yield* call("readsForMe.get", {})
      yield* call("readsForMe.set", { botId: mine, reads, never })
      assert.strictEqual((yield* call("readsForMe.readers", { conversationId: dm("p_hussein") as never })).length, 1)
      yield* call("muteExceptions.set", yield* call("muteExceptions.get", { chat }))
      assert.isNotNull(yield* call("dailyStory.get", {}))
      yield* call("dailyStory.viewed", {})
      yield* call("dailyStory.setSettings", yield* call("dailyStory.settings", {}))
      const [place] = yield* call("bots.channelPlaces", { botId })
      yield* call("bots.setChannelPlace", { botId, channelId: place!.channelId, patch: { writePosts: false } })
      const [story] = yield* call("channelStories.list", {})
      yield* call("channelStories.viewed", { id: story!.id })
      yield* call("channelStories.delete", { id: story!.id })
      // The contract's own limits hold on the way in.
      const long = call("privateMessages.ask", { ...asked, text: "x".repeat(MAX_ASK_LENGTH + 1) })
      assert.isTrue((yield* Effect.exit(long))._tag === "Failure")
    }).pipe(Effect.provide(layerFake(db)))
  })
  it.effect("the stream says Subscribed, then what changes", () => {
    const { db } = fresh()
    return Effect.gen(function* () {
      const client = yield* NawahClient
      const seen: Array<string> = []
      yield* client.summaries.pipe(
        Stream.tap((s) =>
          Effect.sync(() => {
            seen.push(s._tag === "Event" ? s.event._tag : s._tag)
            if (s._tag === "Subscribed") setTimeout(() => db.summaries.setMine("g_product", { nowLine: false }), 5)
          }),
        ),
        Stream.take(3),
        Stream.runDrain,
      )
      assert.deepStrictEqual(seen, ["Subscribed", "NowLineChanged", "Changed"])
    }).pipe(Effect.provide(layerFake(db)))
  })
})
