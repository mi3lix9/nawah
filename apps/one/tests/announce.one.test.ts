import { applyLive, type Store } from "@nawah/client"
import { FakeDb, layerFake } from "@nawah/client/fake"
import type { Message } from "@nawah/contracts"
import { ManagedRuntime } from "effect"
import { expect, test } from "one/test"
import { heard, sayWords } from "../src/features/announce/heard.ts"
import { together } from "../src/features/announce/say.ts"
import { makeSession } from "../src/session/session.ts"
import { OPEN_RULES } from "@nawah/contracts"

const wait = (ms: number) => new Promise<void>((r) => setTimeout(() => r(), ms))
const plain = (s: string) => s.replace(/[\u2066-\u2069]/g, "")

const start = async () => {
  const db = new FakeDb()
  const rt = ManagedRuntime.make(layerFake(db))
  const session = makeSession({
    accountId: "me",
    runtime: rt as never,
    onEnded: () => {},
    visible: () => true,
    info: { app: "nawah", name: null, rules: OPEN_RULES, needsSetup: false, accountDeletion: false },
    onInfo: () => {},
    prefs: { read: () => null, write: () => {} },
  })
  await session.summariesKnown
  await wait(300)
  return { db, session, end: () => session.dispose().then(() => rt.dispose()) }
}

test("only somebody else's new message in the open chat is news, and a Bot's answer once it is whole", async () => {
  const { db, session, end } = await start()
  const chat = [...db.rooms.values()].find((r) => r.name === "general")!.conversationId as string
  const here = { conversationId: chat, rootId: null }
  let s: Store = session.getState().store
  const make = (authorId: string, body: string, more: object = {}): Message =>
    db.insertMessage({ conversationId: chat as never, authorId: authorId as never, body, ...more } as never)
  const arrives = (m: Message, at: Parameters<typeof heard>[2] = here) => {
    const kind = heard(s, m, at)
    s = applyLive(s, { _tag: "MessageUpserted", message: m }, { openConversationId: null })
    return kind
  }
  // The chat has to be loaded for its messages to be known.
  await session.call("messages.list", { conversationId: chat as never, beforeSeq: null, limit: 50 }).then((page) => {
    s = { ...s, messages: { ...s.messages, [chat]: page } }
  })
  const hello = make("p_hussein", "Hello **you**")
  expect(arrives(hello)).toBe("message")
  expect(plain(sayWords(s, hello))).toBe("Hussein Al-Hakim: Hello you")
  // Changed, reacted to or answered later: no news.
  expect(arrives({ ...hello, body: "Hello all" })).toBe(null)
  expect(arrives(make(db.meId, "Mine"))).toBe(null)
  expect(arrives(make("p_hussein", "Elsewhere"), { conversationId: "another", rootId: null })).toBe(null)
  const reply = make("p_hussein", "In the Thread", { threadRootId: hello.id })
  expect(heard(s, reply, here)).toBe(null)
  expect(heard(s, reply, { conversationId: chat, rootId: hello.id })).toBe("message")
  const bot = [...db.bots.values()][0]!.id as string
  const answer = { ...make(bot, "", { kind: "bot-reply" }), streaming: true }
  expect(arrives(answer)).toBe(null)
  expect(arrives({ ...answer, body: "It is" })).toBe(null)
  expect(arrives({ ...answer, body: "It is done", streaming: false })).toBe("alone")
  expect(arrives({ ...answer, body: "It is done", streaming: false, replyCount: 1 })).toBe(null)
  await end()
})

test("several at once are counted, and what a Bot asks is still said whole", () => {
  const said = (id: string, kind: "message" | "alone", words: string) => ({ id, kind, words: () => words })
  expect(together([said("a", "message", "Omar: Hi")])).toBe("Omar: Hi")
  expect(together([said("a", "message", "1"), said("b", "message", "2"), said("c", "message", "3")])).toBe(
    "3 new messages",
  )
  expect(
    together([said("a", "message", "1"), said("b", "alone", "Atlas needs your OK"), said("c", "message", "2")]),
  ).toBe("2 new messages. Atlas needs your OK")
})
