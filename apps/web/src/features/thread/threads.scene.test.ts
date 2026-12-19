import type { Message as ChatMessage, PersonWithStatus } from "@nawah/contracts"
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
import { LiveEditor } from "../conversation/editor.ts"
import { ackComposers } from "../conversation/editor.testing.ts"
import { permitted } from "../../app/permissions.testing.ts"

const person = (id: string, name: string) =>
  ({
    person: { id, handle: id.slice(2), displayName: name, avatarColor: "#0f766e", photoUpdatedAt: null, createdAt: 0 },
    status: { presence: "online", dnd: false, custom: null },
  }) as unknown as PersonWithStatus
const ali = person("p_ali", "Ali")
const mama = person("p_mama", "Mama")
const T0 = 1_760_000_000_000

const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const
const route = AppRoute.Room({ params: { groupId: "g1", roomId: "r1" } })

const root = (n: number, o: Partial<Record<keyof ChatMessage, unknown>> = {}) =>
  ({
    id: `m_${n}`,
    conversationId: "c1",
    seq: n,
    authorId: "p_mama",
    kind: "text",
    body: `Topic ${n}`,
    threadRootId: null,
    alsoSentToRoom: false,
    replyTo: null,
    mentions: [],
    reactions: [],
    replyCount: 1,
    lastReplyAt: T0 - n * 1000,
    threadTitle: null,
    threadClosedAt: null,
    threadClosedBy: null,
    botTurnId: null,
    ref: null,
    streaming: false,
    editedAt: null,
    deletedAt: null,
    createdAt: T0 - n * 10_000,
    ...o,
  }) as unknown as ChatMessage

const room = (n: number, name: string) => ({
  room: { id: `r${n}`, groupId: "g1", sectionId: null, conversationId: `c${n}`, name, topic: null, position: n },
  unread: false,
  mentioned: false,
})

/** #general has seven open threads (Topic 1 unread, Topic 1 titled "Launch plan") and one closed one. */
const open = [root(1, { threadTitle: "Launch plan" }), ...[2, 3, 4, 5, 6, 7].map((n) => root(n))]
const closed = root(8, { threadTitle: "Old standup", threadClosedAt: T0, threadClosedBy: "p_mama" })

const team = (o: { role?: "owner" | "admin" | "member"; ui?: Partial<Model["ui"]> } = {}): Model => {
  const m = initialModel({ ...props, route })
  const role = o.role ?? "member"
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: {
      ...m.store,
      me: ali,
      groups: permitted({
        g1: {
          group: { id: "g1", name: "Team", ownerId: "p_mama", photoUpdatedAt: null, createdAt: 0 },
          sections: [],
          rooms: [room(1, "general"), room(2, "plans")],
          members: [
            { groupId: "g1", memberId: "p_mama", role: "owner", joinedAt: 0 },
            { groupId: "g1", memberId: "p_ali", role, joinedAt: 0 },
          ],
          me: { groupId: "g1", memberId: "p_ali", role, joinedAt: 0 },
        } as never,
      }),
      conversations: {
        c1: {
          conversation: { id: "c1", kind: "room", roomId: "r1", groupId: "g1", botId: null, createdAt: 0 },
          members: { people: [ali, mama], bots: [], guests: [], former: [] },
          lastReadSeq: 99,
          receipts: [],
        } as never,
      },
      messages: { c1: [...open, closed].sort((a, b) => a.seq - b.seq) },
      threads: { m_1: [] },
      threadLists: { c1: [...open, closed] },
      threadUnread: { m_1: true },
      // I follow every thread here; a test unfollows one to see it leave the sidebar.
      threadSubscribed: Object.fromEntries([...open, closed].map((m) => [m.id, true])),
    },
    ui: { ...m.ui, ...o.ui },
  }
}

/** What the server answers for #general's Active or Closed tab. */
const loaded = (isClosed: boolean) =>
  Message.LoadedThreads({
    conversationId: "c1",
    page: (isClosed ? [closed] : open).map((m) => ({ root: m, unread: m.id === "m_1", subscribed: true })),
  })

/** Opening a thread loads it and marks it read; its composer's editor mounts. */
const settleOpen = (s: {
  resolve: (...a: Array<any>) => unknown
  expectMount: (l: Locator.Locator, m: any) => unknown
}) => {
  s.resolve(C.OpenThread, Message.LoadedThread({ root: open[0]!, replies: [], subscribed: true }))
  s.resolve(C.MarkThreadRead, Message.Interacted())
  s.expectMount(
    Locator.inside(Locator.attr("data-pane", "thread"), Locator.attr("contenteditable")),
    LiveEditor({ key: "t:m_1", text: "", sel: null, picking: false, multiline: false }),
  )
}

const sidebarThreads = HtmlLocator.role("list", { name: "Threads of #general" })
const threadsButton = HtmlLocator.role("button", { name: "Threads" })
const threadsList = HtmlLocator.role("dialog", { name: "Threads in #general" })
const inList = (l: Locator.Locator) => Locator.inside(threadsList, l)
const panel = HtmlLocator.role("complementary", { name: "Thread" })
const inPanel = (l: Locator.Locator) => Locator.inside(panel, l)

describe("Rooms sidebar threads", () => {
  it.effect(
    "lists a Room's newest open threads under it, unread marked, the rest behind N more; closed ones hide",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(App, { ...props, route })
        ackComposers(s, team())
        s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: "Launch plan, Unread" }))).toExist()
        s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: "Topic 5" }))).toExist()
        s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: "Topic 6" }))).toBeAbsent()
        s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: "2 more" }))).toExist()
        s.expect(Locator.inside(sidebarThreads, Locator.text("Old standup"))).toBeAbsent()
      }),
  )

  it.effect("clicking a thread opens it here and marks it read; the open one is current", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, team())
      s.click(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: "Launch plan, Unread" }))).expectExact(
        C.OpenThread,
        C.MarkThreadRead,
      )
      settleOpen(s)
      s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: "Launch plan" }))).toHaveAttribute(
        "aria-current",
        "true",
      )
    }),
  )
})

describe("A sidebar thread's context menu", () => {
  const menu = HtmlLocator.role("menu", { name: "Thread actions" })
  const item = (name: string) => Locator.inside(menu, HtmlLocator.role("menuitem", { name }))
  const openMenu = MenuEvents.RequestedOpen({ reason: "trigger-press", triggerId: null })
  const pick = (value: string) => MenuEvents.Picked({ value })

  it.effect("a member marks it read and leaves it, without opening it; no Close or Delete", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, team())
      s.childEmit(KitMenu, "thread-m_1", openMenu)
      s.expect(item("Open")).toExist()
      s.expect(item("Leave thread")).toExist()
      s.expect(item("Close thread")).toBeAbsent()
      s.expect(item("Delete thread")).toBeAbsent()
      s.childEmit(KitMenu, "thread-m_1", pick("read")).expectExact(C.MarkThreadRead.make({ rootId: "m_1" }))
      s.resolve(C.MarkThreadRead, Message.Interacted())
      s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: "Launch plan" }))).toExist()
      s.expect(item("Mark as read")).toBeAbsent()
      s.childEmit(KitMenu, "thread-m_1", pick("leave")).expectExact(C.FollowThread.make({ rootId: "m_1", on: false }))
      s.resolve(C.FollowThread, Message.FollowedThread({ rootId: "m_1", on: false }))
      s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: /^Launch plan/ }))).toBeAbsent()
      s.expect(panel).toBeAbsent()
    }),
  )

  it.effect("an admin closes it and deletes it after a confirm, without opening it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, team({ role: "admin" }))
      s.childEmit(KitMenu, "thread-m_2", openMenu)
      s.expect(item("Close thread")).toExist()
      s.childEmit(KitMenu, "thread-m_2", pick("close")).expectExact(
        C.SetThreadClosed.make({ rootId: "m_2", closed: true }),
      )
      s.resolve(
        C.SetThreadClosed,
        Message.Upserted({ message: { ...open[1]!, threadClosedAt: T0, threadClosedBy: "p_ali" as never } }),
      )
      s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: "Topic 2" }))).toBeAbsent()
      s.childEmit(KitMenu, "thread-m_3", pick("delete"))
      const confirm = HtmlLocator.role("dialog", { name: "Delete thread" })
      s.click(Locator.inside(confirm, HtmlLocator.role("button", { name: "Delete thread" }))).expectExact(
        C.DeleteThread.make({ rootId: "m_3" }),
      )
      s.resolve(C.DeleteThread, Message.DeletedThread({ rootId: "m_3" }))
    }),
  )
})

describe("Following a thread", () => {
  it.effect(
    "Leave drops it from the sidebar and its unread dot; it stays in the header list; Join brings it back",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(App, { ...props, route })
        ackComposers(s, team({ ui: { threadRootId: "m_1" } }))
        s.click(inPanel(HtmlLocator.role("button", { name: "Thread actions" })))
        s.click(HtmlLocator.role("menuitem", { name: "Leave thread" })).expectExact(
          C.FollowThread.make({ rootId: "m_1", on: false }),
        )
        s.resolve(C.FollowThread, Message.FollowedThread({ rootId: "m_1", on: false }))
        s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: /^Launch plan/ }))).toBeAbsent()
        // Topic 6 moves up into the five shown.
        s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: "Topic 6" }))).toExist()

        s.click(inPanel(HtmlLocator.role("button", { name: "Thread actions" })))
        s.click(HtmlLocator.role("menuitem", { name: "Join thread" })).expectExact(
          C.FollowThread.make({ rootId: "m_1", on: true }),
        )
        s.resolve(C.FollowThread, Message.FollowedThread({ rootId: "m_1", on: true }))
        s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: /^Launch plan/ }))).toExist()
      }),
  )

  it.effect("a thread I don't follow shows in the header list without an unread mark", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = team({ ui: { threadsPanel: { conversationId: "c1", closed: false, query: "" } } })
      ackComposers(s, { ...m, store: { ...m.store, threadSubscribed: { ...m.store.threadSubscribed, m_1: false } } })
      s.expect(inList(HtmlLocator.role("button", { name: "Launch plan" }))).toExist()
      s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: /^Launch plan/ }))).toBeAbsent()
    }),
  )
})

describe("Header Threads list", () => {
  it.effect("opens from the header, loads, shows Active, Closed on its tab, and filters by search", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, team())
      s.click(threadsButton).expectExact(C.LoadThreads).resolve(C.LoadThreads, loaded(false))
      s.expect(inList(HtmlLocator.role("button", { name: "Topic 7" }))).toExist()
      s.expect(inList(Locator.text("Old standup"))).toBeAbsent()
      s.click(inList(HtmlLocator.role("tab", { name: "Closed" })))
        .expectExact(C.LoadThreads)
        .resolve(C.LoadThreads, loaded(true))
      s.expect(inList(HtmlLocator.role("button", { name: "Old standup" }))).toExist()
      s.expect(inList(HtmlLocator.role("button", { name: "Topic 7" }))).toBeAbsent()
      s.click(inList(HtmlLocator.role("tab", { name: "Active" })))
        .expectExact(C.LoadThreads)
        .resolve(C.LoadThreads, loaded(false))
      s.type(inList(HtmlLocator.role("searchbox", { name: "Search threads" })), "launch")
      s.expect(inList(HtmlLocator.role("button", { name: "Launch plan, Unread" }))).toExist()
      s.expect(inList(HtmlLocator.role("button", { name: "Topic 7" }))).toBeAbsent()
      s.type(inList(HtmlLocator.role("searchbox", { name: "Search threads" })), "nothing like it")
      s.expect(inList(Locator.text("No threads match “nothing like it”"))).toExist()
    }),
  )

  it.effect("a row opens its thread and closes the list", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, team({ ui: { threadsPanel: { conversationId: "c1", closed: false, query: "" } } }))
      s.click(inList(HtmlLocator.role("button", { name: "Launch plan, Unread" }))).expectExact(
        C.OpenThread,
        C.MarkThreadRead,
      )
      settleOpen(s)
      s.expect(threadsList).toBeAbsent()
    }),
  )
})

describe("Thread panel: close, reopen, delete", () => {
  it.effect("deny: a plain member gets only Rename on someone else's thread", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, team({ role: "member", ui: { threadRootId: "m_1" } }))
      s.click(inPanel(HtmlLocator.role("button", { name: "Thread actions" })))
      s.expect(HtmlLocator.role("menuitem", { name: "Rename thread" })).toExist()
      s.expect(HtmlLocator.role("menuitem", { name: "Close thread" })).toBeAbsent()
      s.expect(HtmlLocator.role("menuitem", { name: "Delete thread" })).toBeAbsent()
    }),
  )

  it.effect("an admin closes it (banner with Reopen), reopens it, and deletes it after a confirm", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, team({ role: "admin", ui: { threadRootId: "m_1" } }))
      s.click(inPanel(HtmlLocator.role("button", { name: "Thread actions" })))
      s.click(HtmlLocator.role("menuitem", { name: "Close thread" })).expectExact(C.SetThreadClosed)
      s.resolve(
        C.SetThreadClosed,
        Message.Upserted({ message: { ...open[0]!, threadClosedAt: T0, threadClosedBy: "p_ali" as never } }),
      )
      s.expect(inPanel(Locator.text("This thread is closed. A reply reopens it."))).toExist()
      // Closed threads leave the sidebar.
      s.expect(Locator.inside(sidebarThreads, HtmlLocator.role("button", { name: /^Launch plan/ }))).toBeAbsent()
      s.click(inPanel(HtmlLocator.role("button", { name: "Reopen" }))).expectExact(C.SetThreadClosed)
      s.resolve(C.SetThreadClosed, Message.Upserted({ message: open[0]! }))
      s.expect(inPanel(Locator.text("This thread is closed. A reply reopens it."))).toBeAbsent()

      s.click(inPanel(HtmlLocator.role("button", { name: "Thread actions" })))
      s.click(HtmlLocator.role("menuitem", { name: "Delete thread" }))
      const confirm = HtmlLocator.role("dialog", { name: "Delete thread" })
      s.expect(confirm).toExist()
      s.click(Locator.inside(confirm, HtmlLocator.role("button", { name: "Delete thread" }))).expectExact(
        C.DeleteThread,
      )
      s.resolve(C.DeleteThread, Message.DeletedThread({ rootId: "m_1" }))
      s.expect(panel).toBeAbsent()
    }),
  )
})

describe("Typing in a thread", () => {
  const typingRow = Locator.attr("data-typing")

  it.effect("shows in the thread panel, not in the room", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = team({ ui: { threadRootId: "m_1" } })
      ackComposers(s, { ...m, store: { ...m.store, typing: { m_1: { p_mama: 1 } } } })
      s.expect(Locator.inside(panel, typingRow)).toHaveCount(1)
      s.expect(Locator.inside(Locator.attr("data-pane", "main"), typingRow)).toHaveCount(0)
    }),
  )

  it.effect("my typing in the thread composer tells the others it's in this thread", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, team({ ui: { threadRootId: "m_1" } }))
      const box = Locator.inside(Locator.attr("data-pane", "thread"), Locator.attr("contenteditable"))
      s.mounted(box, LiveEditor, { _tag: "Input", text: "hi" })
        .expectMount(box, LiveEditor({ key: "t:m_1", text: "hi", sel: null, picking: false, multiline: false }))
        .expectExact(C.SendTyping.make({ conversationId: "c1", threadRootId: "m_1" }))
        .resolve(C.SendTyping, Message.CooledTyping({ where: "m_1" }))
    }),
  )
})
