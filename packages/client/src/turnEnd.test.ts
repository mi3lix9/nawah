import { assert, describe, it } from "@effect/vitest"
import type { Message } from "@nawah/contracts"
import { emptyStore, type Store } from "./store.ts"
import { splitBlocks, turnEnd, unanswered, waitingOn } from "./turnEnd.ts"

const reply = (body: string, o: Partial<Record<keyof Message, unknown>> = {}) =>
  ({ kind: "bot-reply", body, streaming: false, ...o }) as unknown as Message

describe("how a Bot's turn ended", () => {
  it("a finished answer has no end to explain, whatever it says", () => {
    assert.deepStrictEqual(turnEnd(reply("All good.")), { how: "done", said: "All good.", why: null })
    // The Bot's own words, not the server's line.
    assert.strictEqual(turnEnd(reply("Failed: 2 tests\n\nBoth are fixed now.")).how, "done")
    assert.strictEqual(turnEnd(reply("Stopped by the shop.")).how, "done")
  })
  it("while it writes nothing has ended", () =>
    assert.strictEqual(turnEnd(reply("Stopped.", { streaming: true })).how, "done"))
  it("keeps what the Bot had said before it was cut off", () =>
    assert.deepStrictEqual(turnEnd(reply("Here is the week\n\nStopped.")), {
      how: "stopped",
      said: "Here is the week",
      why: null,
    }))
  it("tells the computer, the server and a failure apart", () => {
    assert.strictEqual(turnEnd(reply("Interrupted: your computer went offline.")).how, "offline")
    assert.strictEqual(turnEnd(reply("Interrupted: the server restarted.")).how, "restarted")
    assert.strictEqual(turnEnd(reply("Stopped: the Bot was deleted.")).how, "deleted")
    assert.deepStrictEqual(turnEnd(reply("Failed: something went wrong.")), { how: "failed", said: "", why: null })
    assert.deepStrictEqual(turnEnd(reply("Failed: the page asks for a sign-in")), {
      how: "failed",
      said: "",
      why: "the page asks for a sign-in",
    })
    assert.strictEqual(turnEnd(reply("Couldn't start this turn: no such model")).how, "not-started")
  })
  it("a plan's limit is its own ending: trying again at once won't help", () => {
    for (const why of [
      "Claude AI usage limit reached|1760000000",
      "You've hit your limit · resets 3pm",
      "429 rate_limit_error",
      "insufficient_quota",
    ])
      assert.strictEqual(turnEnd(reply(`Failed: ${why}`)).how, "limit", why)
    assert.strictEqual(turnEnd(reply("Failed: the file is over the size limit of the disk")).how, "failed")
  })
})

describe("a message its Bot hasn't taken yet", () => {
  const me = { person: { id: "p_me" } }
  const store = (state: string): Store =>
    ({
      ...emptyStore,
      me,
      botStatus: { b_1: { botId: "b_1", state, detail: null } },
      conversations: {
        c_1: {
          conversation: { id: "c_1", kind: "bot-chat" },
          members: { people: [], bots: [{ bot: { id: "b_1" }, status: { state } }] },
        },
      },
    }) as unknown as Store
  const mine = {
    id: "m_1",
    conversationId: "c_1",
    authorId: "p_me",
    kind: "text",
    deletedAt: null,
    replyCount: 0,
    lastReplyAt: null,
  } as never
  const said = (o: object) => ({ id: "m_2", authorId: "b_1", kind: "bot-reply", deletedAt: null, ...o }) as never

  it("waits for the computer, for the turn before it, or is just starting", () => {
    assert.strictEqual(waitingOn(store("off"), "c_1", [mine])?.why, "off")
    assert.strictEqual(waitingOn(store("idle"), "c_1", [mine])?.why, "starting")
    assert.strictEqual(waitingOn(store("working"), "c_1", [said({ streaming: true }), mine])?.why, "next")
    assert.strictEqual(waitingOn(store("needs-you"), "c_1", [mine])?.why, "next")
  })
  it("a message answered in its own Thread waits for nothing", () =>
    assert.isNull(waitingOn(store("idle"), "c_1", [{ ...(mine as object), replyCount: 2 } as never])))
  it("is over once the Bot answers under it, and never counts what others or the Bot wrote", () => {
    assert.isNull(waitingOn(store("working"), "c_1", [mine, said({ streaming: true })]))
    assert.isNull(waitingOn(store("idle"), "c_1", [said({ streaming: false })]))
    assert.isNull(waitingOn(store("idle"), "c_1", []))
  })
  it("stays answered after the Bot's reply was deleted: nothing runs", () => {
    assert.isNull(waitingOn(store("idle"), "c_1", [mine, said({ streaming: false, deletedAt: 5 })]))
    // The reply isn't loaded; the message still knows when it was answered.
    const answered = { ...(mine as object), replyCount: 0, lastReplyAt: 4 } as never
    assert.isNull(waitingOn(store("idle"), "c_1", [answered]))
    // Nor does it wait in the list of Threads.
    assert.deepStrictEqual([unanswered(answered), unanswered(mine)], [false, true])
    // What I write after it waits again.
    const next = { ...(mine as object), id: "m_3" } as never
    assert.strictEqual(waitingOn(store("idle"), "c_1", [mine, said({ deletedAt: 5 }), next])?.message.id, "m_3")
  })
})

describe("a long answer in pieces", () => {
  it("splits at blank lines, and puts back together the same", () => {
    const text = "One\n\nTwo\nlines\n\n- a\n\n- b\n\nEnd"
    assert.strictEqual(splitBlocks(text).join("\n\n"), text)
    assert.deepStrictEqual(splitBlocks("One\n\nTwo"), ["One", "Two"])
  })
  it("never cuts code or a list in two", () => {
    assert.deepStrictEqual(splitBlocks("Look:\n\n```ts\na\n\nb\n```\n\nDone"), ["Look:", "```ts\na\n\nb\n```", "Done"])
    assert.deepStrictEqual(splitBlocks("1. a\n\n2. b\n\n   more\n\nDone"), ["1. a\n\n2. b\n\n   more", "Done"])
    // Still being written: the fence has no end yet.
    assert.deepStrictEqual(splitBlocks("A\n\n```\nx\n\ny"), ["A", "```\nx\n\ny"])
  })
  it("what was written stays the same piece while more arrives", () => {
    const text = Array.from({ length: 50 }, (_, i) => `Paragraph ${i} with some words.`).join("\n\n")
    const before = splitBlocks(text.slice(0, text.length / 2))
    const after = splitBlocks(text)
    assert.deepStrictEqual(after.slice(0, before.length - 1), before.slice(0, -1))
  })
})
