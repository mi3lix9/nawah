import { describe, expect, it } from "@effect/vitest"
import { emptyStore, type Store } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { botThreadRows, botThreads } from "./logic.ts"

const msg = (o: Partial<Record<keyof Message, unknown>> & { id: string; at: number }): Message =>
  ({
    conversationId: "c1",
    authorId: "p_me",
    kind: "text",
    body: o.id,
    threadRootId: null,
    replyCount: 0,
    lastReplyAt: null,
    deletedAt: null,
    threadTitle: null,
    threadClosedAt: null,
    createdAt: o.at,
    ...o,
  }) as unknown as Message

const store = (o: Partial<Store>): Store =>
  ({ ...emptyStore, me: { person: { id: "p_me" } }, ...o }) as unknown as Store

describe("botThreadRows", () => {
  const open = msg({ id: "open", at: 1, replyCount: 2, lastReplyAt: 50 })
  const closed = msg({ id: "closed", at: 2, replyCount: 1, lastReplyAt: 60, threadClosedAt: 70 })
  const waiting = msg({ id: "waiting", at: 40 })
  const theirs = msg({ id: "theirs", at: 45, authorId: "b1", kind: "bot-reply" })
  const s = store({ threadLists: { c1: [closed, open] }, messages: { c1: [open, closed, waiting, theirs] } })

  it("lists open threads and my unanswered messages, newest activity first; never closed ones", () => {
    expect(botThreadRows(s, "c1").map((m) => m.id)).toEqual(["open", "waiting"])
  })
  it("matches the search on the thread's name", () => {
    expect(botThreadRows(s, "c1", " WAIT ").map((m) => m.id)).toEqual(["waiting"])
    expect(botThreadRows(s, "c1", "nothing")).toEqual([])
  })
  it("drops deleted roots and is empty for an unknown chat", () => {
    const gone = store({ threadLists: { c1: [{ ...open, deletedAt: 9 } as Message] } })
    expect(botThreadRows(gone, "c1")).toEqual([])
    expect(botThreadRows(s, "nope")).toEqual([])
  })
})

describe("botThreads", () => {
  const chat = (chatMode: string) =>
    store({
      conversations: {
        c1: { conversation: { kind: "bot-chat" }, members: { bots: [{ bot: { chatMode } }] } },
      } as never,
    })
  it("is true for a threads-mode Bot chat only", () => {
    expect(botThreads(chat("threads"), "c1")).toBe(true)
    expect(botThreads(chat("single"), "c1")).toBe(false)
    expect(botThreads(store({}), "c1")).toBe(false)
  })
})
