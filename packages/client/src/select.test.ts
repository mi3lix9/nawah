import type { HomeRow, Message } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { customStatus, homeRowPreview, personPhotoKey, photoKey, runningTurn } from "./select.ts"
import { emptyStore, type Store } from "./store.ts"

const reply = (over: Partial<Message>): Message =>
  ({ id: "m1", authorId: "b1", kind: "bot-reply", streaming: true, botTurnId: "t1", ...over }) as Message

describe("runningTurn (D13)", () => {
  it("is the Bot's streaming reply with a turn to stop", () => {
    assert.strictEqual(runningTurn([reply({})], "b1")?.botTurnId, "t1")
  })
  it("a streaming reply without a turn id has nothing to stop", () => {
    assert.isNull(runningTurn([reply({ botTurnId: null })], "b1"))
  })
})

describe("customStatus", () => {
  const now = new Date(2026, 0, 1, 10, 0).getTime()
  it("empty or cleared is null", () => {
    assert.isNull(customStatus({ emoji: "", text: "", clearAfter: "1h", clear: false }, now))
    assert.isNull(customStatus({ emoji: "🌴", text: "Away", clearAfter: "1h", clear: true }, now))
  })
  it("clear after sets until; today is the local end of day", () => {
    assert.deepStrictEqual(customStatus({ emoji: "🌴", text: "", clearAfter: "1h", clear: false }, now), {
      emoji: "🌴",
      until: now + 3_600_000,
    })
    assert.strictEqual(
      customStatus({ emoji: "", text: "Out", clearAfter: "today", clear: false }, now)?.until,
      new Date(2026, 0, 1, 23, 59, 59, 999).getTime(),
    )
    assert.deepStrictEqual(customStatus({ emoji: "", text: "Out", clearAfter: "never", clear: false }, now), {
      text: "Out",
    })
  })
})

describe("homeRowPreview", () => {
  const me = { person: { id: "p_me", displayName: "Me" } } as Store["me"]
  const row = (kind: string, lastMessage: Partial<Message> | null) =>
    ({
      type: "conversation",
      conversation: { id: "c1", kind },
      members: { people: [{ person: { id: "p_b", displayName: "Badr Hamad" } }], bots: [] },
      lastMessage: lastMessage && { deletedAt: null, streaming: false, ...lastMessage },
    }) as unknown as HomeRow
  const store = { ...emptyStore, me }
  it("a chat shows the other person's text alone, mine with You", () => {
    assert.deepStrictEqual(homeRowPreview(store, row("chat", { authorId: "p_b", body: "hi" } as never)), {
      text: "hi",
      tone: "muted",
    })
    assert.strictEqual(homeRowPreview(store, row("chat", { authorId: "p_me", body: "yo" } as never)).text, "You: yo")
  })
  it("no message yet", () => {
    assert.strictEqual(homeRowPreview(store, row("chat", null)).text, "No messages yet")
  })
})

describe("photo cache keys", () => {
  const at = (id: string, photoUpdatedAt: number | null) => ({ id, photoUpdatedAt })
  it("a Group's is <id>:<photoUpdatedAt>, new with each photo, none without one", () => {
    assert.strictEqual(photoKey(at("g_1", 1700)), "g_1:1700")
    assert.notStrictEqual(photoKey(at("g_1", 1800)), photoKey(at("g_1", 1700)))
    assert.isNull(photoKey(at("g_1", null)))
  })
  it("a person's is p:<id>:<photoUpdatedAt>, none without a photo, and never a Group's", () => {
    assert.strictEqual(personPhotoKey(at("p_1", 5)), "p:p_1:5")
    assert.isNull(personPhotoKey(at("p_1", null)))
    assert.notStrictEqual(personPhotoKey(at("g_1", 5)), photoKey(at("g_1", 5)))
  })
})
