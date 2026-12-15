import type { Approval, BotWithStatus, Message as ChatMessage, PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"

// Owner decision: a Bot answers in a thread under the person's message; its steps sit in that thread.
const ali = {
  person: { id: "p_ali", handle: "ali", displayName: "Ali Al-Shaikh", avatarColor: "#0f766e", createdAt: 0 },
  status: { presence: "online", dnd: false, custom: null },
} as unknown as PersonWithStatus
const atlas = {
  bot: { id: "b_atlas", ownerId: "p_ali", handle: "atlas", displayName: "Atlas", t3ProjectName: "nawah" },
  status: { botId: "b_atlas", state: "working", detail: null },
} as unknown as BotWithStatus

const msg = (over: Partial<Record<keyof ChatMessage, unknown>>) =>
  ({
    id: "m_q",
    conversationId: "c_bot",
    seq: 1,
    authorId: "p_ali",
    kind: "text",
    body: "why does checkout flake?",
    ref: null,
    threadRootId: null,
    alsoSentToRoom: false,
    mentions: [],
    reactions: [],
    replyCount: 0,
    lastReplyAt: null,
    botTurnId: null,
    streaming: false,
    editedAt: null,
    deletedAt: null,
    createdAt: 0,
    ...over,
  }) as unknown as ChatMessage

const root = msg({ replyCount: 2 })
const reply = msg({
  id: "m_r",
  seq: 2,
  authorId: "b_atlas",
  kind: "bot-reply",
  body: "On it.",
  threadRootId: "m_q",
  botTurnId: "t1",
  streaming: true,
})
const step = (id: string, body: string, turn = "t1", rootId = "m_q") =>
  msg({ id, authorId: "b_atlas", kind: "bot-step", body, threadRootId: rootId, botTurnId: turn })
const card = msg({
  id: "m_c",
  seq: 5,
  authorId: "b_atlas",
  kind: "approval",
  body: "Needs approval",
  ref: "a1",
  threadRootId: "m_q",
  botTurnId: "t1",
})
const approval = {
  id: "a1",
  botId: "b_atlas",
  state: "pending",
  summary: "Run the test suite",
  tool: "Bash",
  detail: "bun run test",
  decidedBy: null,
} as unknown as Approval

const props = { sessionId: "s1", theme: "system", listWidth: 340, mobile: false, t3: false } as const
const route = AppRoute.Conversation({ params: { conversationId: "c_bot" } })

const withThread = (
  rootMsg: ChatMessage,
  replies: ReadonlyArray<ChatMessage>,
  threadRootId: string = rootMsg.id,
): Model => {
  const m = initialModel({ ...props, route })
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: {
      ...m.store,
      me: ali,
      bots: [atlas],
      approvals: { a1: approval },
      conversations: {
        c_bot: {
          conversation: {
            id: "c_bot",
            kind: "bot-chat",
            roomId: null,
            groupId: null,
            botId: "b_atlas",
            title: null,
            createdAt: 0,
          },
          members: { people: [ali], bots: [atlas] },
          lastReadSeq: 9,
        } as never,
      },
      messages: { c_bot: [rootMsg] },
      threads: { [threadRootId]: replies },
    },
    ui: { ...m.ui, threadRootId },
  }
}

const panel = HtmlLocator.role("complementary", { name: "Thread" })
const inPanel = (l: Locator.Locator) => Locator.inside(panel, l)

describe("Thread panel with Bot turns", () => {
  it.effect("shows the reply, its steps folded under it, the approval card in place, and Stop", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(withThread(root, [reply, step("s1", "Searched the project"), step("s2", "Read checkout.test.ts"), card]))
      s.expect(inPanel(Locator.text("On it."))).toExist()
      s.expect(inPanel(Locator.text("2 steps", { exact: true }))).toExist()
      s.expect(inPanel(HtmlLocator.role("group", { name: /^Approval: Run the test suite/ }))).toExist()
      s.expect(inPanel(HtmlLocator.role("button", { name: "Stop" }))).toExist()
      // steps don't count as replies
      s.expect(inPanel(Locator.text("2 replies", { exact: true }))).toExist()
    }),
  )

  it.effect("each turn gets only its own steps", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const done = { ...reply, streaming: false }
      const second = msg({ ...reply, id: "m_r2", seq: 7, botTurnId: "t2", body: "Done.", streaming: false })
      s.given(withThread(root, [done, step("s1", "a"), second, step("s3", "b", "t2"), step("s4", "c", "t2")]))
      s.expect(inPanel(Locator.text("1 step", { exact: true }))).toExist()
      s.expect(inPanel(Locator.text("2 steps", { exact: true }))).toExist()
      s.expect(inPanel(HtmlLocator.role("button", { name: "Stop" }))).toBeAbsent()
    }),
  )

  it.effect("old data: a Bot reply as the root still shows its steps", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const oldRoot = { ...reply, threadRootId: null, streaming: false }
      s.given(withThread(oldRoot, [step("s1", "Ran bun run test", "t1", "m_r")], "m_r"))
      const task = HtmlLocator.role("complementary", { name: "Task" })
      s.expect(Locator.inside(task, Locator.text("1 step", { exact: true }))).toExist()
      s.expect(Locator.inside(task, Locator.text("0 replies", { exact: true }))).toExist()
    }),
  )

  it.effect("the Bot chat header has New thread", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(withThread(root, [reply]))
      s.expect(HtmlLocator.role("button", { name: "New thread" })).toExist()
      s.expect(HtmlLocator.role("button", { name: "Stop Atlas" })).toExist()
    }),
  )
})
