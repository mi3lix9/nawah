import { assert, describe, it } from "@effect/vitest"
import type { AutomationDraft, LiveEvent } from "@nawah/contracts"
import { applyLive } from "../live.ts"
import { emptyStore } from "../store.ts"
import { liveTeamRun, roomConnections, outsideContact } from "../agents.ts"
import { FakeDb, FakeError } from "./db.ts"

const fresh = () => {
  const db = new FakeDb(() => Date.UTC(2026, 11, 21, 10, 0))
  db.delay = 0
  const events: Array<LiveEvent> = []
  db.listen((e) => events.push(e))
  return { db, events }
}

const draft = (patch: Partial<AutomationDraft> = {}): AutomationDraft => ({
  name: "Standup",
  enabled: true,
  when: { _tag: "weekly", days: [0, 1, 2, 3, 4], time: "09:30" },
  prompt: "Start the standup",
  target: { _tag: "bot-chat" },
  activeHours: null,
  timeZone: "UTC",
  thread: "continue",
  skipIfNothingNew: false,
  ...patch,
})

const refuses = (f: () => unknown, tag: FakeError["tag"]) => {
  try {
    f()
  } catch (e) {
    assert.instanceOf(e, FakeError)
    assert.strictEqual((e as FakeError).tag, tag)
    return
  }
  assert.fail(`expected ${tag}`)
}

describe("fake agents", () => {
  it("seeds a briefing, a check-in and a Bot-made follow-up with next times", () => {
    const { db } = fresh()
    const list = db.agents.list("b_atlas")
    const names = list.map((a) => a.name)
    assert.includeMembers(names, ["Morning briefing", "Check-in", "Check Hussein replied"])
    assert.strictEqual(list.find((a) => a.name === "Check Hussein replied")!.createdBy, "bot")
    assert.isNotNull(list.find((a) => a.name === "Morning briefing")!.nextAt)
  })

  it("save computes nextAt, pushes AutomationUpserted, and a webhook gets a URL that rotates", () => {
    const { db, events } = fresh()
    const a = db.agents.save("b_atlas", null, draft())
    assert.strictEqual(a.nextAt, Date.UTC(2026, 11, 22, 9, 30))
    assert.strictEqual(events.at(-1)?._tag, "AutomationUpserted")
    const hook = db.agents.save("b_atlas", null, draft({ when: { _tag: "webhook" } }))
    assert.isNotNull(hook.webhookUrl)
    assert.notStrictEqual(db.agents.rotate(hook.id).webhookUrl, hook.webhookUrl)
  })

  it("only the owner, and only conversations the Bot is in", () => {
    const { db } = fresh()
    refuses(() => db.agents.list("b_reviewer"), "Forbidden")
    refuses(
      () =>
        db.agents.save("b_atlas", null, draft({ target: { _tag: "conversation", conversationId: "c_nope" as never } })),
      "Invalid",
    )
  })

  it("runNow posts a reply with the automation chip and records the run", async () => {
    const { db, events } = fresh()
    const a = db.agents.save("b_atlas", null, draft())
    const run = db.agents.runNow(a.id, "a sample")
    assert.strictEqual(run.outcome, "running")
    await new Promise((r) => setTimeout(r, 10))
    const done = db.agents.runsOf(a.id, null)[0]!
    assert.strictEqual(done.outcome, "posted")
    const posted = events.find((e) => e._tag === "MessageUpserted" && e.message.automation?.id === a.id)
    assert.isDefined(posted)
  })

  it("roster: Bots of mine that accept asks", () => {
    const { db } = fresh()
    const handles = db.agents.roster("b_atlas").map((r) => r.handle)
    assert.includeMembers(handles, ["coder", "qa"])
    assert.notInclude(handles, "atlas")
  })

  it("a team run in #releases: stop ends every step", () => {
    const { db } = fresh()
    const run = [...db.agents.teamRuns.values()][0]!
    assert.strictEqual(run.state, "running")
    let store = applyLive(emptyStore, { _tag: "TeamRunUpserted", run }, { openConversationId: null })
    assert.strictEqual(liveTeamRun(store, run.rootMessageId)?.id, run.id)
    const stopped = db.agents.stop(run.id)
    assert.isTrue(stopped.steps.every((s) => s.endedAt !== null))
    store = applyLive(store, { _tag: "TeamRunUpserted", run: stopped }, { openConversationId: null })
    assert.isNull(liveTeamRun(store, run.rootMessageId))
  })

  it("connections: list, a room of the Group, contacts, and the live store", () => {
    const { db } = fresh()
    const list = db.agents.connectionsOf("g_team")
    const email = list.find((c) => c.kind === "email")!
    refuses(
      () =>
        db.agents.saveConnection("g_team", null, { kind: "telegram", name: "TG", roomId: email.roomId, enabled: true }),
      "Invalid",
    )
    const web = db.agents.saveConnection("g_team", null, {
      kind: "web-chat",
      name: "Site",
      roomId: email.roomId,
      enabled: true,
    })
    assert.match(web.address!, /webchat/)
    let store = applyLive(emptyStore, { _tag: "ConnectionUpserted", connection: email }, { openConversationId: null })
    assert.strictEqual(roomConnections(store, email.roomId).length, 1)
    store = { ...store, outsideContacts: { [email.roomId]: db.agents.contactsIn(email.roomId) } }
    assert.strictEqual(outsideContact(store, "x_khalid")?.name, "Khalid Saeed")
    store = applyLive(
      store,
      { _tag: "ConnectionRemoved", id: email.id, groupId: email.groupId },
      { openConversationId: null },
    )
    assert.strictEqual(roomConnections(store, email.roomId).length, 0)
  })

  it("connections.rotateKey: a webhook or email Connection gets a new address; others are refused", () => {
    const { db, events } = fresh()
    const email = db.agents.connectionsOf("g_team").find((c) => c.kind === "email")!
    const rotated = db.agents.rotateConnectionKey(email.id)
    assert.notStrictEqual(rotated.address, email.address)
    assert.deepStrictEqual(events.at(-1), { _tag: "ConnectionUpserted", connection: rotated })
    const web = db.agents.saveConnection("g_team", null, {
      kind: "web-chat",
      name: "Site",
      roomId: email.roomId,
      enabled: true,
    })
    refuses(() => db.agents.rotateConnectionKey(web.id), "Invalid")
    refuses(() => db.agents.rotateConnectionKey("cn_nope"), "NotFound")
  })

  it("an internal note stays internal; a reply in an outside Thread goes out the same way", () => {
    const { db } = fresh()
    const email = db.agents.connectionsOf("g_team").find((c) => c.kind === "email")!
    const room = db.rooms.get(email.roomId)!
    const root = db.messages.get(room.conversationId)!.find((m) => m.authorId === "x_khalid")!
    const base = { conversationId: room.conversationId, body: "On it", threadRootId: root.id, alsoSentToRoom: false }
    const note = db.send({ ...base, clientId: "n1", visibility: "internal" })
    assert.strictEqual(note.visibility, "internal")
    assert.strictEqual(note.via, null)
    const out = db.send({ ...base, clientId: "n2" })
    assert.strictEqual(out.via, "email")
    assert.strictEqual(db.agents.setOwner(root.id, "p_ali").threadOwner, "p_ali")
  })
})
