import { assert, describe, it } from "@effect/vitest"
import type { HomeRow } from "@nawah/contracts"
import { FakeDb } from "./fake/db.ts"
import { applyLive } from "./live.ts"
import type { SessionCall } from "./NawahClient.ts"
import { withLoaded } from "./receipts.ts"
import { emptyStore, type Store } from "./store.ts"
import { nowLineOf, withSummariesRule } from "./summaries.ts"
import { makeSummaryFollower } from "./summaryFollower.ts"

const settle = () => new Promise<void>((r) => setTimeout(r, 0))

/** A session's store and follower against the fake server; `offline` drops what the server says. */
const world = () => {
  const db = new FakeDb(() => 1_760_000_000_000)
  const asked: Array<string> = []
  let store: Store = withSummariesRule({ ...emptyStore, me: db.personWithStatus(db.meId), home: db.homeRows() }, "on")
  let offline = false
  let broken = false
  const answers: Record<string, (p: never) => unknown> = {
    "summaries.nowLines": () => db.summaries.nowLines(),
    "summaries.mine": ({ groupId }: { groupId: string }) => db.summaries.mine(groupId),
    "privateMessages.list": ({ conversationId }: { conversationId: string }) => db.summaries.list(conversationId),
    "summaries.groupSettings": ({ botId }: { botId: string }) => db.summaries.groupSettings(botId),
  }
  const call = (async (tag: string, payload: never) => {
    asked.push([tag, ...Object.values(payload)].join(" "))
    return answers[tag]!(payload)
  }) as unknown as SessionCall
  const update = (f: (s: Store) => Store) => void (store = f(store))
  const follower = makeSummaryFollower({
    call,
    read: () => store,
    update,
    preload: async (id) => {
      asked.push(`load ${id}`)
      if (broken) throw new Error("offline")
      update((s) => withLoaded(s, id, db.conversationInfo(id), db.list(id, null, 50)))
    },
    openConversation: () => null,
  })
  db.listen((e) => {
    if (offline) return
    store = applyLive(store, e, { openConversationId: null })
    follower.onLive(e)
  })
  db.summaries.listen((event) => {
    if (!offline) follower.onSummary({ _tag: "Event", event })
  })
  const row = (groupId: string): HomeRow => store.home.find((r) => r.type === "group" && r.group.id === groupId)!
  const room = (groupId: string, name = "general") =>
    [...db.rooms.values()].find((r) => r.groupId === groupId && r.name === name)!.conversationId as string
  return {
    db,
    asked,
    row,
    room,
    line: (groupId: string) => nowLineOf(store, row(groupId))?.text ?? null,
    store: () => store,
    say: (conversationId: string, body: string) =>
      db.publish(db.insertMessage({ conversationId, authorId: "p_hassan", body })),
    connect: async () => {
      offline = false
      follower.connected()
      update((s) => ({ ...s, home: db.homeRows() }))
      follower.bootstrapped([])
      follower.onSummary({ _tag: "Subscribed" })
      await settle()
    },
    disconnect: () => void (offline = true),
    breakLoads: (on: boolean) => void (broken = on),
  }
}

describe("summary follower: Now lines after a reconnect", () => {
  it("a cached room of a Group with several is loaded again, so a line that got old goes", async () => {
    const w = world()
    await w.connect()
    assert.strictEqual(w.line("g_team"), "Release notes wait for you")
    w.disconnect()
    w.say(w.room("g_team"), "Something new while I was away")
    assert.strictEqual(w.line("g_team"), "Release notes wait for you")
    w.asked.length = 0
    await w.connect()
    assert.include(w.asked, `load ${w.room("g_team")}`)
    assert.isNull(w.line("g_team"))
  })
  it("each room once per connection, and again when loading it failed", async () => {
    const w = world()
    const loads = () => w.asked.filter((a) => a === `load ${w.room("g_team")}`).length
    w.breakLoads(true)
    await w.connect()
    const failed = loads()
    assert.isNull(w.line("g_team"))
    w.breakLoads(false)
    w.db.summaries.setMine("g_team", { nowLine: true })
    await settle()
    assert.strictEqual(loads(), failed + 1)
    assert.isNotNull(w.line("g_team"))
    w.db.summaries.setMine("g_team", { nowLine: true })
    await settle()
    assert.strictEqual(loads(), failed + 1)
  })
})

describe("summary follower: a Group I get into during the session", () => {
  it("its choices and its line load with its row; other rows changing asks nothing", async () => {
    const w = world()
    const at = w.db.members.findIndex((m) => m.groupId === "g_product" && m.memberId === w.db.meId)
    const me = w.db.members[at]!
    w.db.members.splice(at, 1)
    w.db.participants.get(w.room("g_product"))!.delete(w.db.meId)
    await w.connect()
    assert.isUndefined(w.store().summaries.mine["g_product"])
    w.asked.length = 0
    w.say(w.room("g_team", "design"), "Hello")
    await settle()
    assert.deepStrictEqual(w.asked, [])
    w.db.members.push(me)
    w.db.participants.get(w.room("g_product"))!.set(w.db.meId, 0)
    w.db.emitHomeRow({ _tag: "Group", id: "g_product" })
    await settle()
    assert.strictEqual(w.store().summaries.mine["g_product"]?.botName, "Team Bot")
    assert.strictEqual(w.line("g_product"), "Login fix waits for your review")
  })
  it("left and joined again: asked again", async () => {
    const w = world()
    await w.connect()
    const gone = { _tag: "HomeRowRemoved", conversationId: null, groupId: "g_product" as never } as const
    w.db.emit(gone)
    assert.isFalse("g_product" in w.store().summaries.mine)
    w.db.emitHomeRow({ _tag: "Group", id: "g_product" })
    await settle()
    assert.strictEqual(w.store().summaries.mine["g_product"]?.botName, "Team Bot")
  })
})

describe("summary follower: off", () => {
  it("asks nothing at all", async () => {
    const w = world()
    const off = makeSummaryFollower({
      call: (() => assert.fail("no call")) as unknown as SessionCall,
      read: () => withSummariesRule(w.store(), "off"),
      update: () => {},
      preload: () => assert.fail("no load"),
      openConversation: () => null,
    })
    off.connected()
    off.bootstrapped(["c_1"])
    off.onLive({ _tag: "HomeRowUpserted", row: w.row("g_team") })
    await settle()
  })
})
