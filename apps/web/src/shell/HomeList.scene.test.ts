import type { PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../app/App.ts"
import * as C from "../app/commands.ts"
import { Message } from "../app/messages.ts"
import { initialModel, type Model } from "../app/model.ts"
import { AppRoute, conversationHref } from "../app/route.ts"
import { ackComposers } from "../features/conversation/editor.testing.ts"

const ali = {
  person: { id: "p_ali", handle: "ali", displayName: "Ali", avatarColor: "#0f766e", createdAt: 0 },
  status: { presence: "online", dnd: false, custom: null },
} as unknown as PersonWithStatus
const sara = {
  person: { id: "p_sara", handle: "sara", displayName: "Sara", avatarColor: "#7c3aed", createdAt: 0 },
  status: { presence: "online", dnd: false, custom: null },
} as unknown as PersonWithStatus
const conversation = { id: "c1", kind: "chat", roomId: null, groupId: null, botId: null, createdAt: 0 }

const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const

const signedIn = (route: Model["route"]): Model => {
  const m = initialModel({ ...props, route })
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: {
      ...m.store,
      me: ali,
      conversations: {
        c1: {
          conversation,
          members: { people: [sara, ali], bots: [], guests: [], former: [] },
          lastReadSeq: 0,
        } as never,
      },
      home: [
        {
          type: "conversation",
          conversation,
          members: { people: [sara, ali], bots: [], guests: [], former: [] },
          lastMessage: null,
          unread: true,
          mentioned: false,
        } as never,
      ],
      messages: { c1: [] },
    },
  }
}

const row = HtmlLocator.role("link", { name: /^Sara/ })

describe("the chat list sidebar", () => {
  it.effect("New sits at the bottom, outside the list, on every page", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      s.given(signedIn(AppRoute.Home()))
      const nav = HtmlLocator.role("navigation", { name: "Chats" })
      const newRow = HtmlLocator.role("button", { name: "New Chat, Group or Bot" })
      s.expect(newRow).toExist()
      s.expect(Locator.inside(nav, newRow)).toBeAbsent()
      const route = AppRoute.Conversation({ params: { conversationId: "c1" } })
      ackComposers(s, signedIn(route))
      s.expect(newRow).toExist()
      s.expect(Locator.inside(nav, newRow)).toBeAbsent()
    }),
  )

  it.effect("the filter beside the search shows one kind of chat", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      s.given(signedIn(AppRoute.Home()))
      const pick = (name: string) => {
        s.click(HtmlLocator.role("button", { name: /^Filter chats/ }))
        s.click(HtmlLocator.role("menuitemradio", { name }))
      }
      pick("Groups")
      s.expect(row).toBeAbsent()
      // A click outside the sidebar closes the menu too.
      s.click(HtmlLocator.role("button", { name: /^Filter chats/ }))
      s.expect(HtmlLocator.role("menu", { name: "Filter chats" })).toExist()
      s.click(Locator.attr("data-menu-scrim"))
      s.expect(HtmlLocator.role("menu", { name: "Filter chats" })).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Filter chats: Groups" })).toHaveAttribute("aria-expanded", "false")
      pick("Unread")
      s.expect(row).toExist()
      // Mentions keeps only the rows marked "@": Sara's is unread, not a mention.
      pick("Mentions")
      s.expect(row).toBeAbsent()
      pick("Bots")
      s.expect(row).toBeAbsent()
      pick("People")
      s.expect(row).toExist()
    }),
  )

  it.effect("top is the toggle, then the search pill with its filter inside; no title", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      s.given(signedIn(AppRoute.Home()))
      s.expect(HtmlLocator.role("heading", { name: "Chats" })).toBeAbsent()
      s.expect(
        Locator.inside(Locator.tag("header"), HtmlLocator.role("searchbox", { name: "Find a chat or Group" })),
      ).toExist()
      s.expect(HtmlLocator.role("link", { name: /^Inbox/ })).toBeAbsent()
      s.expect(HtmlLocator.role("searchbox", { name: "Find a chat or Group" })).toExist()
      s.expect(HtmlLocator.role("button", { name: "New Chat, Group or Bot" })).toExist()
      s.expect(row).toHaveAttribute("href", conversationHref("c1"))
      s.expect(row).toHaveAttribute("data-unread", "")
      const search = Locator.className("rounded-full")
      s.expect(Locator.inside(search, HtmlLocator.role("searchbox", { name: "Find a chat or Group" }))).toExist()
      s.expect(Locator.inside(search, HtmlLocator.role("button", { name: /^Filter chats/ }))).toExist()
    }),
  )

  it.effect("the open chat is highlighted by .side-row, the same on every page", () =>
    Effect.gen(function* () {
      const route = AppRoute.Conversation({ params: { conversationId: "c1" } })
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, signedIn(route))
      s.expect(row).toHaveAttribute("aria-current", "page")
      s.expect(row).toHaveAttribute("class", /^(?!.*bg-\[).*side-row/)
    }),
  )

  it.effect("one list everywhere; closing removes it entirely, and the page's own button brings it back", () =>
    Effect.gen(function* () {
      const route = AppRoute.Conversation({ params: { conversationId: "c1" } })
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, signedIn(route))
      const pane = Locator.attr("data-pane", "list")
      s.expect(Locator.inside(pane, HtmlLocator.role("searchbox", { name: "Find a chat or Group" }))).toExist()
      s.expect(Locator.inside(pane, HtmlLocator.role("button", { name: "New Chat, Group or Bot" }))).toExist()
      s.expect(Locator.inside(pane, Locator.attr("data-account-trigger"))).toExist()
      s.expect(Locator.attr("data-rail")).toBeAbsent()
      s.expect(Locator.attr("data-list-closed")).toBeAbsent()
      s.click(HtmlLocator.role("button", { name: "Hide the chat list (⌘B)" }))
      s.expectExact(C.SaveListPinned.make({ pinned: false })).resolve(C.SaveListPinned, Message.Ignored())
      s.expect(pane).toBeAbsent()
      // The conversation's top bar is the first pane now: it carries the button that opens the list.
      const main = Locator.and(Locator.attr("data-pane", "main"), Locator.attr("data-list-closed"))
      s.expect(Locator.inside(main, HtmlLocator.role("button", { name: "Show the chat list (⌘B)" }))).toExist()
      s.click(Locator.inside(main, HtmlLocator.role("button", { name: "Show the chat list (⌘B)" })))
      s.expectExact(C.SaveListPinned.make({ pinned: true })).resolve(C.SaveListPinned, Message.Ignored())
      s.expect(pane).toExist()
      s.expect(Locator.attr("data-list-closed")).toBeAbsent()
    }),
  )
})
