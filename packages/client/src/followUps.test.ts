import { assert, describe, it } from "@effect/vitest"
import type { MySummaries, PrivateMessage } from "@nawah/contracts"
import {
  askDraft,
  type AskedBot,
  closeAskBox,
  leaveAskBox,
  makeFollowUps,
  openAskBox,
  pendingAsksIn,
  seenByOwner,
  withAskDraft,
} from "./followUps.ts"
import { FakeDb } from "./fake/db.ts"
import { applyLive } from "./live.ts"
import type { SessionCall } from "./NawahClient.ts"
import { emptyStore, NO_FOLLOW_UPS, type Store } from "./store.ts"
import { askProblem, privateMessagesOf, withMySummaries, withSummariesRule } from "./summaries.ts"

const db = new FakeDb(() => 1_760_000_000_000)
const room = [...db.rooms.values()].find((r) => r.groupId === "g_product")!.conversationId
const team: AskedBot = {
  conversationId: room,
  botId: "b_team",
  botName: "Team Bot",
  ownerId: "p_omar",
  ownerName: "Omar Haddad",
}
const mine = (patch: Partial<MySummaries> = {}) => ({ ...db.summaries.mine("g_product")!, ...patch })
const start = (): Store =>
  withMySummaries(
    withSummariesRule(
      { ...emptyStore, me: db.personWithStatus(db.meId), conversations: { [room]: db.conversationInfo(room) } },
      "on",
    ),
    "g_product",
    mine(),
  )
const answered = (id: string, botId = "b_team", failed = false): PrivateMessage =>
  ({
    id,
    conversationId: room,
    botId,
    botName: "Bot",
    ownerId: "p_omar",
    ownerName: "Omar Haddad",
    afterSeq: 9,
    createdAt: 1,
    content: { _tag: "answer", question: "Why?", answer: null, sources: [], failed },
  }) as unknown as PrivateMessage

/** One account's session, as the app wires it: `end` is its dispose. Calls wait until answered. */
const session = (prefs = new Map<string, string>()) => {
  let store = start()
  let ended = false
  const sent: Array<{
    readonly tag: string
    readonly payload: Record<string, unknown>
    readonly ok: (value?: unknown) => Promise<void>
    readonly fail: (tag: string) => Promise<void>
  }> = []
  const settle = () => new Promise<void>((r) => setTimeout(r, 0))
  const call = ((tag: string, payload: Record<string, unknown>) =>
    new Promise((resolve, reject) => {
      sent.push({
        tag,
        payload,
        ok: (value) => (resolve(value), settle()),
        fail: (t) => (reject(Object.assign(new Error(`failed: ${t}`), { _tag: t })), settle()),
      })
    })) as unknown as SessionCall
  const update = (f: (s: Store) => Store) => {
    if (!ended) store = f(store)
  }
  const actions = makeFollowUps({
    call,
    read: () => store,
    update,
    firsts: { get: (k) => prefs.get(k) ?? null, set: (k, v) => void prefs.set(k, v) },
  })
  return { actions, sent, update, store: () => store, end: () => void (ended = true), prefs }
}
const shown = (s: Store) => privateMessagesOf(s, room).map((m) => m.id as string)

describe("private questions belong to one session", () => {
  it("a new session has none of the last one's box, words, questions or answers", async () => {
    const old = session()
    old.update((s) => withAskDraft(openAskBox(s, team), room, "my secret"))
    old.actions.ask(team, "another secret")
    old.end()
    const next = session()
    assert.deepStrictEqual(next.store().followUps, NO_FOLLOW_UPS)
    assert.deepStrictEqual(emptyStore.followUps, NO_FOLLOW_UPS)
    // The late answer to the old account's question.
    await old.sent[0]!.ok(answered("pm_late"))
    assert.notInclude(JSON.stringify(next.store()), "secret")
    assert.deepStrictEqual(shown(next.store()), [])
    assert.deepStrictEqual(shown(old.store()), [])
  })
  it("the remembered first question is one person's: another account on the device is told again", async () => {
    const a = session()
    a.actions.ask(team, "Why?")
    await a.sent[0]!.ok(answered("pm_1"))
    assert.strictEqual(a.actions.first("b_team"), "pm_1")
    const b = session(a.prefs)
    b.update((s) => ({ ...s, me: db.personWithStatus("p_hassan") }))
    assert.isNull(b.actions.first("b_team"))
  })
  it("losing the conversation takes them along", () => {
    const s = session()
    s.update((x) => withAskDraft(openAskBox(x, team), room, "secret"))
    s.actions.ask(team, "Why?")
    const event = { _tag: "HomeRowRemoved", conversationId: room, groupId: null } as const
    assert.deepStrictEqual(applyLive(s.store(), event, { openConversationId: null }).followUps, NO_FOLLOW_UPS)
  })
})

describe("the private box", () => {
  const open = () => withAskDraft(openAskBox(start(), team), room, "half a question")

  it("closes with a reason, and keeps my words, when another Bot reads, none does, or follow-ups go off", () => {
    for (const [next, why] of [
      [mine({ botId: "b_atlas" as never }), "changed"],
      [null, "changed"],
      [mine({ followUps: false }), "off"],
    ] as const) {
      const s = withMySummaries(open(), "g_product", next)
      assert.isNull(s.followUps.box)
      assert.deepStrictEqual(s.followUps.closed, { bot: team, why })
      assert.strictEqual(askDraft(s, room), "half a question")
      assert.strictEqual(openAskBox(s, team), s)
    }
    const off = withSummariesRule(open(), "off")
    assert.strictEqual(off.followUps.closed?.why, "off")
    assert.strictEqual(askDraft(off, room), "half a question")
  })
  it("stays open while nothing changed, and while my choices aren't loaded", () => {
    assert.deepStrictEqual(withMySummaries(open(), "g_product", mine({ topics: false })).followUps.box, team)
    assert.deepStrictEqual(withMySummaries(open(), "g_team", null).followUps.box, team)
    const unloaded = open()
    const s = { ...unloaded, summaries: { ...unloaded.summaries, mine: {} } }
    assert.deepStrictEqual(withMySummaries(s, "g_team", null).followUps.box, team)
  })
  it("a line from a Bot that no longer reads offers no question to it", () => {
    assert.isNull(askProblem(start(), team))
    assert.strictEqual(askProblem(start(), { ...team, botId: "b_old" }), "changed")
    assert.isNull(openAskBox(start(), { ...team, botId: "b_old" }).followUps.box)
  })
  it("another conversation closes it; Cancel says nothing", () => {
    assert.strictEqual(leaveAskBox(open(), room).followUps.box, open().followUps.box ?? null)
    assert.isNull(leaveAskBox(open(), "c_other").followUps.box)
    assert.isNull(closeAskBox(open()).followUps.closed)
    assert.strictEqual(askDraft(closeAskBox(open()), room), "half a question")
  })
  it("my own Bot needs no word about who runs it", () => {
    assert.isTrue(seenByOwner(start(), team))
    assert.isFalse(seenByOwner(start(), { ...team, ownerId: "p_ali" }))
  })
})

describe("asking", () => {
  it("waits, then becomes the private message; an event that came first with the answer stays", async () => {
    const s = session()
    s.actions.ask(team, "Why?")
    assert.strictEqual(pendingAsksIn(s.store(), room).length, 1)
    const done = answered("pm_1")
    const withAnswer = { ...done, content: { ...done.content, answer: "Because." } } as PrivateMessage
    s.update((x) => ({
      ...x,
      summaries: { ...x.summaries, privateMessages: { [room]: [withAnswer] } },
    }))
    await s.sent[0]!.ok(done)
    assert.strictEqual(pendingAsksIn(s.store(), room).length, 0)
    assert.deepStrictEqual(privateMessagesOf(s.store(), room), [withAnswer])
  })
  it("the owner note is kept under the Bot that answered, not the one I meant", async () => {
    const s = session()
    s.actions.ask(team, "Why?")
    await s.sent[0]!.ok(answered("pm_1", "b_atlas"))
    assert.isNull(s.actions.first("b_team"))
    assert.strictEqual(s.actions.first("b_atlas"), "pm_1")
  })
  it("one that failed stays, and is sent again once however often I tap", async () => {
    const s = session()
    const key = s.actions.ask(team, "Why?")
    await s.sent[0]!.fail("Offline")
    assert.strictEqual(pendingAsksIn(s.store(), room)[0]!.error, "failed: Offline")
    s.actions.retry(key)
    s.actions.retry(key)
    assert.strictEqual(s.sent.length, 2)
    // The same question to the server, so it is never asked twice.
    assert.deepStrictEqual(s.sent[0]!.payload, { conversationId: room, botId: "b_team", clientId: key, text: "Why?" })
    assert.deepStrictEqual(s.sent[1]!.payload, s.sent[0]!.payload)
    await s.sent[1]!.ok(answered("pm_1"))
    assert.deepStrictEqual(shown(s.store()), ["pm_1"])
  })
  it("closed on another device meanwhile (Conflict): it goes, without an error", async () => {
    const s = session()
    s.actions.ask(team, "Why?")
    await s.sent[0]!.fail("Conflict")
    assert.strictEqual(pendingAsksIn(s.store(), room).length, 0)
  })
  it("refused because another Bot reads by now (Invalid): it stays, with the reason", async () => {
    const s = session()
    s.actions.ask(team, "Why?")
    await s.sent[0]!.fail("Invalid")
    assert.strictEqual(pendingAsksIn(s.store(), room)[0]!.error, "failed: Invalid")
  })
  it("Try again does nothing for a Bot that no longer reads here", async () => {
    const s = session()
    const key = s.actions.ask(team, "Why?")
    await s.sent[0]!.fail("Offline")
    s.update((x) => withMySummaries(x, "g_product", mine({ botId: "b_atlas" as never })))
    s.actions.retry(key)
    assert.isNull(s.actions.again(answered("pm_0", "b_team", true), () => {}))
    assert.strictEqual(s.sent.length, 1)
  })
  it("asking a failed one again closes it and moves the owner note along", async () => {
    const s = session()
    s.actions.ask(team, "Why?")
    await s.sent[0]!.ok(answered("pm_1", "b_team", true))
    s.actions.again(answered("pm_1", "b_team", true), () => {})
    assert.deepStrictEqual(
      s.sent.map((x) => x.tag),
      ["privateMessages.ask", "privateMessages.close", "privateMessages.ask"],
    )
    await s.sent[1]!.ok()
    await s.sent[2]!.ok(answered("pm_2"))
    assert.strictEqual(s.actions.first("b_team"), "pm_2")
  })
})

describe("✕", () => {
  it("on a question on its way: gone at once, closed on the server, and its answer never shows", async () => {
    const s = session()
    s.actions.cancel(s.actions.ask(team, "Why?"))
    assert.strictEqual(pendingAsksIn(s.store(), room).length, 0)
    await s.sent[0]!.ok(answered("pm_1"))
    assert.deepStrictEqual(s.sent[1]!.payload, { id: "pm_1" })
    assert.strictEqual(s.sent[1]!.tag, "privateMessages.close")
    await s.sent[1]!.ok()
    assert.deepStrictEqual(shown(s.store()), [])
    assert.isNull(s.actions.first("b_team"))
  })
  it("the server couldn't close it: it shows again, so nothing is left there unseen", async () => {
    const s = session()
    s.actions.cancel(s.actions.ask(team, "Why?"))
    await s.sent[0]!.ok(answered("pm_1"))
    await s.sent[1]!.fail("Offline")
    assert.deepStrictEqual(shown(s.store()), ["pm_1"])
  })
  it("on a private message: back with a reason when it fails, gone for good when it already was", async () => {
    const said: Array<string> = []
    const s = session()
    s.actions.ask(team, "Why?")
    await s.sent[0]!.ok(answered("pm_1"))
    s.actions.close(answered("pm_1"), (m) => said.push(m))
    assert.deepStrictEqual(shown(s.store()), [])
    await s.sent[1]!.fail("Offline")
    assert.deepStrictEqual([shown(s.store()), said], [["pm_1"], ["failed: Offline"]])
    s.actions.close(answered("pm_1"), (m) => said.push(m))
    await s.sent[2]!.fail("NotFound")
    assert.deepStrictEqual([shown(s.store()), said.length], [[], 1])
  })
})
