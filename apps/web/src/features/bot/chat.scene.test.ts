import type { BotWithStatus, Message as ChatMessage, PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Menu as KitMenu, MenuEvents } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { dayLabel } from "../../app/select.ts"
import { LiveEditor } from "../conversation/editor.ts"
import { ackComposers } from "../conversation/editor.testing.ts"

// A Bot chat in "threads" mode reads like a Group with rooms; in "single" mode like a plain 1:1 chat.
const ali = {
  person: {
    id: "p_ali",
    handle: "ali",
    displayName: "Ali",
    avatarColor: "#0f766e",
    photoUpdatedAt: null,
    createdAt: 0,
  },
  status: { presence: "online", dnd: false, custom: null },
} as unknown as PersonWithStatus
const atlasIn = (chatMode: "threads" | "single") =>
  ({
    bot: {
      id: "b_atlas",
      ownerId: "p_ali",
      handle: "atlas",
      displayName: "Atlas",
      connectorId: "k1",
      t3ProjectName: "nawah",
      replyIn: "mention",
      runtimeMode: "auto",
      model: null,
      chatMode,
      guestAccess: "off",
      photoUpdatedAt: null,
    },
    status: { botId: "b_atlas", state: "idle", detail: null },
  }) as unknown as BotWithStatus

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
    threadTitle: null,
    threadClosedAt: null,
    botTurnId: null,
    streaming: false,
    editedAt: null,
    deletedAt: null,
    createdAt: 0,
    ...over,
  }) as unknown as ChatMessage

const flake = msg({ id: "m_flake", seq: 1, replyCount: 1, lastReplyAt: 3000, threadTitle: "Checkout flake" })
const deploy = msg({ id: "m_deploy", seq: 2, body: "deploy the gateway", replyCount: 2, lastReplyAt: 2000 })
const old = msg({
  id: "m_old",
  seq: 3,
  body: "rename the repo",
  replyCount: 1,
  lastReplyAt: 1000,
  threadClosedAt: 1500,
})
const queued = msg({ id: "m_new", seq: 4, body: "write the changelog", createdAt: 4000 })

const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const
const route = AppRoute.Conversation({ params: { conversationId: "c_bot" } })

const world = (
  chatMode: "threads" | "single",
  o: { flow?: ReadonlyArray<ChatMessage>; root?: string | null; width?: number; over?: Partial<Model["store"]> } = {},
): Model => {
  const m = initialModel({ ...props, windowWidth: o.width ?? props.windowWidth, route })
  const atlas = atlasIn(chatMode)
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: {
      ...m.store,
      me: ali,
      bots: [atlas],
      conversations: {
        c_bot: {
          conversation: { id: "c_bot", kind: "bot-chat", roomId: null, groupId: null, botId: "b_atlas", title: null },
          members: { people: [ali], bots: [atlas], guests: [], former: [] },
          lastReadSeq: 9,
        } as never,
      },
      messages: { c_bot: o.flow ?? [flake, deploy, old, queued] },
      threadLists: { c_bot: [flake, deploy, old] },
      threads: o.root ? { [o.root]: [] } : {},
      ...o.over,
    },
    ui: { ...m.ui, threadRootId: o.root ?? null },
  }
}

const main = (l: Locator.Locator) => Locator.inside(Locator.attr("data-pane", "main"), l)
const editor = (key: string) => LiveEditor({ key, text: "", sel: null, picking: false, multiline: false })
const pane = HtmlLocator.role("complementary", { name: "Threads with Atlas" })
const inPane = (l: Locator.Locator) => Locator.inside(pane, l)
const row = (name: RegExp) => inPane(HtmlLocator.role("button", { name }))

describe("Bot chat in threads mode", () => {
  it.effect(
    "a threads pane beside the page lists its threads, newest first, with waiting ones; no Active / Closed tabs",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(App, { ...props, route })
        ackComposers(s, world("threads"))
        s.expect(row(/^write the changelog, Waiting$/)).toExist()
        s.expect(row(/^Checkout flake$/)).toExist()
        s.expect(row(/^deploy the gateway$/)).toExist()
        s.expect(row(/^rename the repo/)).toBeAbsent()
        // No thread open: the start screen, with the composer that starts one.
        s.expect(HtmlLocator.role("heading", { name: "Start a thread with Atlas" })).toExist()
        s.expect(inPane(HtmlLocator.role("button", { name: "New thread" }))).toHaveAttribute("aria-current", "page")
        s.expect(inPane(HtmlLocator.role("tab", { name: "Closed" }))).toBeAbsent()
        s.expect(inPane(HtmlLocator.role("tab", { name: "Active" }))).toBeAbsent()
      }),
  )

  it.effect("a row opens its thread full width with the breadcrumb Bot › thread; New thread goes back", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, world("threads"))
      s.click(row(/^Checkout flake$/))
        .expectExact(C.OpenThread.make({ rootId: "m_flake" }))
        .resolve(C.OpenThread, Message.Ignored())
      s.expectMount(main(Locator.attr("contenteditable")), editor("t:m_flake"))
      s.expect(HtmlLocator.role("region", { name: "Thread" })).toExist()
      // Not the narrow side panel.
      s.expect(HtmlLocator.role("complementary", { name: "Thread" })).toBeAbsent()
      s.expect(Locator.attr("data-crumbs")).toHaveText(/Atlas.*Checkout flake/)
      s.expect(row(/^Checkout flake$/)).toHaveAttribute("aria-current", "true")
      s.click(inPane(HtmlLocator.role("button", { name: "New thread" }))).resolve(C.FocusComposer, Message.Ignored())
      s.expectMount(main(Locator.attr("contenteditable")), editor("c_bot"))
      s.expect(HtmlLocator.role("heading", { name: "Start a thread with Atlas" })).toExist()
    }),
  )

  it.effect("an open thread reads as one chat: its day comes before the first message, not after it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const answer = msg({
        id: "m_a",
        seq: 5,
        authorId: "b_atlas",
        kind: "bot-reply",
        body: "a race",
        threadRootId: "m_flake",
      })
      ackComposers(s, world("threads", { root: "m_flake", over: { threads: { m_flake: [answer] } } }))
      const day = dayLabel(0, Date.now())
      s.expect(HtmlLocator.role("list", { name: "Messages" })).toHaveText(
        new RegExp(`^${day}.*why does checkout flake\\?.*a race`),
      )
    }),
  )

  it.effect("each thread shows the Bot's state: working, needs you, waiting", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, world("threads", { over: { botThreads: { m_flake: "working", m_deploy: "needs-you" } } }))
      s.expect(row(/^Checkout flake, Working$/)).toExist()
      s.expect(row(/^deploy the gateway, Needs you$/)).toExist()
      s.expect(row(/^write the changelog, Waiting$/)).toExist()
    }),
  )

  it.effect("deny: a Bot's thread menu has no Close thread, even for who started it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, world("threads", { root: "m_flake" }))
      s.click(HtmlLocator.role("button", { name: "Thread actions" }))
      s.expect(HtmlLocator.role("menuitem", { name: "Rename thread" })).toExist()
      s.expect(HtmlLocator.role("menuitem", { name: "Delete thread" })).toExist()
      s.expect(HtmlLocator.role("menuitem", { name: "Close thread" })).toBeAbsent()
    }),
  )

  it.effect("phone: the button by the composer opens the threads drawer; a row opens its thread and closes it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, world("threads", { root: "m_flake" }))
      const drawer = HtmlLocator.role("dialog", { name: "Threads with Atlas" })
      const inDrawer = (l: Locator.Locator) => Locator.inside(drawer, l)
      s.expect(drawer).toBeAbsent()
      s.expect(HtmlLocator.role("textbox", { name: "Message Atlas…" })).toExist()
      s.click(HtmlLocator.role("button", { name: "Threads" }))
      s.expect(inDrawer(HtmlLocator.role("button", { name: "New thread" }))).toExist()
      s.click(inDrawer(HtmlLocator.role("button", { name: /^deploy the gateway$/ })))
        .expectExact(C.OpenThread.make({ rootId: "m_deploy" }))
        .resolve(C.OpenThread, Message.Ignored())
      s.expect(drawer).toBeAbsent()
      s.click(HtmlLocator.role("button", { name: "Threads" }))
      s.click(inDrawer(HtmlLocator.role("button", { name: "New thread" }))).resolve(C.FocusComposer, Message.Ignored())
      s.expect(drawer).toBeAbsent()
      s.expectMount(main(Locator.attr("contenteditable")), editor("c_bot"))
      s.expect(HtmlLocator.role("heading", { name: "Start a thread with Atlas" })).toExist()
    }),
  )

  it.effect("phone drawer: a long-press on a thread renames it (opening it first); no Close thread", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, world("threads", { root: "m_flake" }))
      const menu = HtmlLocator.role("menu", { name: "Thread actions" })
      const item = (name: string) => Locator.inside(menu, HtmlLocator.role("menuitem", { name }))
      s.click(HtmlLocator.role("button", { name: "Threads" }))
      s.childEmit(KitMenu, "thread-m_deploy", MenuEvents.RequestedOpen({ reason: "trigger-press", triggerId: null }))
      s.expect(item("Rename thread")).toExist()
      s.expect(item("Delete thread")).toExist()
      s.expect(item("Close thread")).toBeAbsent()
      s.childEmit(KitMenu, "thread-m_deploy", MenuEvents.Picked({ value: "rename" }))
        .expectExact(C.OpenThread.make({ rootId: "m_deploy" }), C.FocusThreadName.make())
        .resolve(C.OpenThread, Message.Ignored())
        .resolve(C.FocusThreadName, Message.Ignored())
      s.expect(HtmlLocator.role("dialog", { name: "Threads with Atlas" })).toBeAbsent()
      s.expect(HtmlLocator.role("textbox", { name: "Thread name" })).toHaveValue("deploy the gateway")
    }),
  )

  it.effect("the search narrows the list by name", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, world("threads"))
      s.type(inPane(HtmlLocator.role("searchbox", { name: "Search threads" })), "deploy")
      s.expect(row(/^deploy the gateway$/)).toExist()
      s.expect(row(/^Checkout flake$/)).toBeAbsent()
    }),
  )

  it.effect("phone: no side pane; the start screen stacks the threads list, and a thread has Back", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, windowWidth: 390, mobile: true, route })
      ackComposers(s, world("threads", { width: 390 }))
      s.expect(Locator.attr("data-show", "main")).toExist()
      const list = HtmlLocator.role("region", { name: "Threads with Atlas" })
      s.expect(Locator.inside(list, HtmlLocator.role("button", { name: /^Checkout flake$/ }))).toExist()
      ackComposers(s, world("threads", { width: 390, root: "m_flake" }))
      s.expect(Locator.attr("data-show", "main")).toExist()
      s.click(Locator.and(HtmlLocator.role("button", { name: "Back to Atlas" }), Locator.attr("title", "All threads")))
      s.expectMount(main(Locator.attr("contenteditable")), editor("c_bot"))
      s.expect(HtmlLocator.role("heading", { name: "Start a thread with Atlas" })).toExist()
    }),
  )
})

describe("Bot chat in single mode", () => {
  const turn = (id: string, seq: number, body: string, turnId: string) =>
    msg({ id, seq, authorId: "b_atlas", kind: "bot-reply", body, botTurnId: turnId })
  const step = (id: string, seq: number, body: string, turnId: string) =>
    msg({ id, seq, authorId: "b_atlas", kind: "bot-step", body, botTurnId: turnId })
  const flow = [
    msg({ id: "m_1", seq: 1, body: "hi" }),
    turn("m_2", 2, "Hello!", "t1"),
    step("m_3", 3, "Ran bun test", "t1"),
    msg({ id: "m_4", seq: 4, authorId: "b_atlas", kind: "system", body: "New conversation", ref: "new-conversation" }),
    msg({ id: "m_5", seq: 5, body: "fresh start" }),
  ]

  it.effect(
    "one column: replies inline with their steps folded, a divider where it started over; no threads pane",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(App, { ...props, route })
        ackComposers(s, world("single", { flow }))
        s.expect(pane).toBeAbsent()
        const list = HtmlLocator.role("list", { name: "Messages" })
        s.expect(Locator.inside(list, Locator.text("Hello!"))).toExist()
        s.expect(Locator.inside(list, Locator.text("1 step", { exact: true }))).toExist()
        // The step is folded under its reply, not a row of its own.
        s.expect(Locator.inside(list, Locator.attr("data-message-id", "m_3"))).toBeAbsent()
        s.expect(Locator.attr("data-divider", "new-conversation")).toHaveText(/New conversation/)
      }),
  )

  it.effect("New conversation starts over", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, world("single", { flow }))
      // The room's capsules: the Bot in the title capsule, New conversation an icon in the actions capsule.
      s.expect(
        Locator.inside(Locator.attr("data-title"), HtmlLocator.role("button", { name: "Atlas, Bot settings" })),
      ).toExist()
      s.expect(
        Locator.inside(Locator.attr("data-header-actions"), HtmlLocator.role("button", { name: "New conversation" })),
      ).toExist()
      s.click(HtmlLocator.role("button", { name: "New conversation" })).expectExact(
        C.NewConversation.make({ conversationId: "c_bot" }),
        C.FocusComposer.make({ pane: "main" }),
      )
      s.resolve(C.NewConversation, Message.Ignored()).resolve(C.FocusComposer, Message.Ignored())
    }),
  )
})

describe("Bot settings: chat mode", () => {
  it.effect("two cards, Threads picked by default; picking One chat saves chatMode single", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = world("threads")
      ackComposers(s, m)
      s.click(inPane(HtmlLocator.role("button", { name: "Atlas, Bot settings" }))).expectExact(
        C.LoadRules.make({ botId: "b_atlas" }),
        C.LoadModels.make({ connectorId: "k1" }),
      )
      s.resolve(C.LoadRules, Message.Ignored()).resolve(C.LoadModels, Message.Ignored())
      const group = HtmlLocator.role("radiogroup", { name: "Chat mode" })
      s.expect(Locator.inside(group, HtmlLocator.role("radio", { name: /^Threads/ }))).toHaveAttribute(
        "aria-checked",
        "true",
      )
      s.click(Locator.inside(group, HtmlLocator.role("radio", { name: /^One chat/ })))
      s.expect(Locator.inside(group, HtmlLocator.role("radio", { name: /^One chat/ }))).toHaveAttribute(
        "aria-checked",
        "true",
      )
      s.click(HtmlLocator.role("button", { name: "Save" })).expectExact(
        C.UpdateBot.make({
          botId: "b_atlas",
          displayName: "Atlas",
          replyIn: "mention",
          chatMode: "single",
          guestAccess: "off",
          runtimeMode: "auto",
          model: null,
        }),
      )
      s.resolve(C.UpdateBot, Message.Ignored())
    }),
  )
})
