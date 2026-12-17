import type { Approval, HomeRow, Message } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { approvalClosed, customStatus, homeRowPreview, runningTurn, todoProgress } from "./select.ts"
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
    assert.strictEqual(
      homeRowPreview(store, row("chat", { authorId: "p_me", body: "yo" } as never)).text,
      "You: \u2068yo\u2069",
    )
  })
  it("a Bot's page shows its title, never its HTML", () => {
    const m = { authorId: "p_b", kind: "bot-html", body: "<h1>x</h1>", ref: "Report" } as never
    assert.strictEqual(homeRowPreview(store, row("chat", m)).text, "📄 Report")
  })
  it("no message yet", () => {
    assert.strictEqual(homeRowPreview(store, row("chat", null)).text, "No messages yet")
  })
})

describe("zen bot turns", () => {
  const approval = (state: Approval["state"]) => ({ id: "ap1", state }) as unknown as Approval
  const card = (body: string) => ({ id: "a1", kind: "approval", ref: "ap1", body }) as Message
  const store = emptyStore

  it("approvalClosed: hides decided or answered cards, keeps open ones and plain messages", () => {
    assert.isFalse(approvalClosed(store, card("Needs approval")))
    assert.isFalse(approvalClosed(store, card("Asks a question")))
    for (const b of ["Allowed", "Always allowed", "Denied", "Expired", "Answered"])
      assert.isTrue(approvalClosed(store, card(b)))
    assert.isFalse(approvalClosed({ ...store, approvals: { ap1: approval("pending") } }, card("Allowed")))
    assert.isTrue(approvalClosed({ ...store, approvals: { ap1: approval("allowed") } }, card("Needs approval")))
    assert.isFalse(approvalClosed(store, { id: "t", kind: "message", body: "Allowed" } as unknown as Message))
  })

  it("todoProgress: done of total, the running item before the next pending one", () => {
    const todos = [
      { text: "Plan", status: "completed" },
      { text: "Test", status: "running" },
      { text: "Ship", status: "pending" },
    ]
    assert.deepStrictEqual(todoProgress(todos), { done: 1, total: 3, now: todos[1] })
    assert.strictEqual(todoProgress([todos[0]!, todos[2]!]).now, todos[2])
  })
})
