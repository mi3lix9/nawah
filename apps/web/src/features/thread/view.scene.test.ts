import type { Approval, BotWithStatus, Message as ChatMessage, PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { ackComposers } from "../conversation/editor.testing.ts"

// Owner decision: a Bot answers in a thread under the person's message; its steps sit in that thread.
// The side panel shows in a "single" Bot chat (a thread from before the switch) and in rooms; a "threads" Bot chat
// shows its thread full width (features/bot/chat.scene.test.ts).
const ali = {
  person: {
    id: "p_ali",
    handle: "ali",
    displayName: "Ali Al-Shaikh",
    avatarColor: "#0f766e",
    photoUpdatedAt: null,
    createdAt: 0,
  },
  status: { presence: "online", dnd: false, custom: null },
} as unknown as PersonWithStatus
const atlas = {
  bot: {
    id: "b_atlas",
    ownerId: "p_ali",
    handle: "atlas",
    displayName: "Atlas",
    t3ProjectName: "nawah",
    chatMode: "single",
  },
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
    replyTo: null,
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

const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const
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
          members: { people: [ali], bots: [atlas], guests: [], former: [] },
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
      ackComposers(
        s,
        withThread(root, [reply, step("s1", "Searched the project"), step("s2", "Read checkout.test.ts"), card]),
      )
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
      ackComposers(s, withThread(root, [done, step("s1", "a"), second, step("s3", "b", "t2"), step("s4", "c", "t2")]))
      s.expect(inPanel(Locator.text("1 step", { exact: true }))).toExist()
      s.expect(inPanel(Locator.text("2 steps", { exact: true }))).toExist()
      s.expect(inPanel(HtmlLocator.role("button", { name: "Stop" }))).toBeAbsent()
    }),
  )

  it.effect("zen: while the to-do line shows, the steps line hides", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const working = { ...reply, body: "", streaming: true }
      const m = withThread(root, [working, step("s1", "a")])
      const todos = { m_r: [{ text: "Write the fix", status: "running" as const }] }
      ackComposers(s, { ...m, store: { ...m.store, todos } })
      s.expect(inPanel(Locator.text("0 of 1", { exact: false }))).toExist()
      s.expect(inPanel(Locator.text("1 step", { exact: true }))).toBeAbsent()
    }),
  )

  it.effect("old data: a Bot reply as the root still shows its steps", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const oldRoot = { ...reply, threadRootId: null, streaming: false }
      ackComposers(s, withThread(oldRoot, [step("s1", "Ran bun run test", "t1", "m_r")], "m_r"))
      const task = HtmlLocator.role("complementary", { name: "Task" })
      s.expect(Locator.inside(task, Locator.text("1 step", { exact: true }))).toExist()
      s.expect(Locator.inside(task, Locator.text("0 replies", { exact: true }))).toExist()
    }),
  )

  it.effect("a single Bot chat's header has New conversation (off while the Bot works) and Stop", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = withThread(root, [reply])
      // The running reply is in the main flow of a "single" chat.
      ackComposers(s, { ...m, store: { ...m.store, messages: { c_bot: [root, { ...reply, threadRootId: null }] } } })
      s.expect(HtmlLocator.role("button", { name: "New conversation" })).toBeDisabled()
      s.expect(HtmlLocator.role("button", { name: "New thread" })).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Stop Atlas" })).toExist()
    }),
  )
})

describe("Thread panel width", () => {
  it.effect("is the remembered width, with a draggable left edge", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = withThread(root, [])
      ackComposers(s, { ...m, ui: { ...m.ui, threadWidth: 520 } })
      s.expect(HtmlLocator.role("complementary", { name: "Thread" })).toHaveAttribute("style", /width: ?520px/)
      const edge = HtmlLocator.role("separator", { name: "Resize the thread" })
      s.expect(edge).toHaveAttribute("aria-valuenow", "520")
      s.fire(edge, "pointerdown", { x: 900 })
      s.expect(Locator.attr("data-drag-overlay")).toExist()
    }),
  )

  it.effect("shows a remembered width wider than the window clamped, keeping the main pane", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = withThread(root, [])
      // 1268 − 340 list − 360 main leaves 568, so a remembered 900 shows clamped; it stays in the model.
      ackComposers(s, { ...m, windowWidth: 1268, ui: { ...m.ui, threadWidth: 900 } })
      s.expect(HtmlLocator.role("complementary", { name: "Thread" })).toHaveAttribute("style", /width: ?568px/)
      s.expect(HtmlLocator.role("separator", { name: "Resize the thread" })).toHaveAttribute("aria-valuenow", "568")
    }),
  )
})

describe("Thread names", () => {
  const header = Locator.inside(panel, HtmlLocator.role("heading", { level: 2 }))
  const field = HtmlLocator.role("textbox", { name: "Thread name" })

  it.effect("the header is the thread's name, else the root's first line", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withThread(msg({ body: "  why does checkout flake?  \nmore detail" }), []))
      s.expect(header).toHaveText("why does checkout flake?")
      ackComposers(s, withThread(msg({ threadTitle: "Checkout flake" }), []))
      s.expect(header).toHaveText("Checkout flake")
    }),
  )

  it.effect("the replies row under a root in the Bot chat's list of threads shows its name", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withThread(msg({ replyCount: 2, threadTitle: "Checkout flake" }), [], "m_other"))
      const list = HtmlLocator.role("list", { name: "Messages" })
      s.expect(Locator.inside(list, HtmlLocator.role("button", { name: /^2 replies ?· Checkout flake$/ }))).toExist()
    }),
  )

  it.effect("Rename: Enter saves the name, and the saved root renames the header", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withThread(root, []))
      s.click(HtmlLocator.role("button", { name: "Thread actions" }))
      s.click(HtmlLocator.role("menuitem", { name: "Rename thread" })).resolve(C.FocusThreadName, Message.Ignored())
      s.expect(field).toHaveValue("why does checkout flake?")
      s.type(field, "  Checkout flake ")
        .submit(field)
        .expectExact(C.RenameThread.make({ rootId: "m_q", title: "Checkout flake" }))
      s.expect(field).toBeAbsent()
      s.resolve(C.RenameThread, Message.Upserted({ message: msg({ ...root, threadTitle: "Checkout flake" }) }))
      s.expect(header).toHaveText("Checkout flake")
    }),
  )

  it.effect("Rename: an empty name clears it (null)", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withThread(msg({ threadTitle: "Old" }), []))
      s.click(HtmlLocator.role("button", { name: "Thread actions" }))
      s.click(HtmlLocator.role("menuitem", { name: "Rename thread" })).resolve(C.FocusThreadName, Message.Ignored())
      s.type(field, "   ")
        .submit(field)
        .expectExact(C.RenameThread.make({ rootId: "m_q", title: null }))
      s.resolve(C.RenameThread, Message.Upserted({ message: root }))
      s.expect(header).toHaveText("why does checkout flake?")
    }),
  )

  it.effect("Rename: Escape cancels and keeps the thread open; over 120 characters can't be saved", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withThread(root, []))
      s.click(HtmlLocator.role("button", { name: "Thread actions" }))
      s.click(HtmlLocator.role("menuitem", { name: "Rename thread" })).resolve(C.FocusThreadName, Message.Ignored())
      s.type(field, "x".repeat(121))
      s.expect(HtmlLocator.role("button", { name: "Save name" })).toBeDisabled()
      s.submit(field)
      s.expect(field).toExist()
      s.fireDocument("keydown", { key: "Escape" })
      s.expect(field).toBeAbsent()
      s.expect(panel).toExist()
      s.expect(header).toHaveText("why does checkout flake?")
    }),
  )
})
