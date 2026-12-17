import type { PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../app/App.ts"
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
      conversations: { c1: { conversation, members: { people: [sara, ali], bots: [] }, lastReadSeq: 0 } as never },
      home: [
        {
          type: "conversation",
          conversation,
          members: { people: [sara, ali], bots: [] },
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
  it.effect("New is the list's first row, and the rail's last item above me", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      s.given(signedIn(AppRoute.Home()))
      const nav = HtmlLocator.role("navigation", { name: "Chats" })
      const newRow = HtmlLocator.role("button", { name: "New Chat, Group or Bot" })
      s.expect(Locator.inside(nav, newRow)).toExist()
      const route = AppRoute.Conversation({ params: { conversationId: "c1" } })
      ackComposers(s, signedIn(route))
      s.expect(Locator.attr("data-rail", "collapsed")).toExist()
      s.expect(Locator.inside(nav, newRow)).toBeAbsent()
      s.expect(newRow).toExist()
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
      pick("Bots")
      s.expect(row).toBeAbsent()
      pick("People")
      s.expect(row).toExist()
      pick("Groups")
      // The rail has no filter control, so it shows every chat.
      const route = AppRoute.Conversation({ params: { conversationId: "c1" } })
      ackComposers(s, { ...signedIn(route), ui: { ...signedIn(route).ui, listKind: "groups" } })
      s.expect(Locator.attr("data-rail", "collapsed")).toExist()
      s.expect(row).toExist()
    }),
  )

  it.effect("top is the title and the Inbox count; search and its filter sit above the list", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      s.given(signedIn(AppRoute.Home()))
      s.expect(HtmlLocator.role("heading", { name: "Chats" })).toExist()
      s.expect(Locator.inside(Locator.tag("header"), HtmlLocator.role("link", { name: /^Inbox/ }))).toHaveAttribute(
        "href",
        AppRoute.Inbox.href(),
      )
      s.expect(HtmlLocator.role("searchbox", { name: "Find a chat or Group" })).toExist()
      s.expect(HtmlLocator.role("button", { name: "New Chat, Group or Bot" })).toExist()
      s.expect(row).toHaveAttribute("href", conversationHref("c1"))
      s.expect(row).toHaveAttribute("data-unread", "")
      s.expect(Locator.attr("data-rail", "open")).toExist()
    }),
  )

  it.effect("on the rail the open chat is marked by its edge pill, not a row-wide highlight", () =>
    Effect.gen(function* () {
      const route = AppRoute.Conversation({ params: { conversationId: "c1" } })
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, signedIn(route))
      s.expect(Locator.attr("data-rail", "collapsed")).toExist()
      s.expect(row).toHaveAttribute("aria-current", "page")
      // The highlight comes from .side-row in styles.css, which the rail overrides; no utility bg on the row.
      s.expect(row).toHaveAttribute("class", /^(?!.*bg-\[).*side-row/)
      s.expect(Locator.inside(row, Locator.className("rail-pill"))).toExist()
    }),
  )

  it.effect("the rail leads to Chats and Inbox with their counts; its peek has the search, New and the account", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Inbox() })
      s.given(signedIn(AppRoute.Inbox()))
      const pane = Locator.attr("data-pane", "list")
      s.expect(Locator.attr("data-rail", "collapsed")).toExist()
      // The rail's rows carry a tooltip; the phone's tab bar (hidden here by CSS) has the same names without one.
      const chats = Locator.and(HtmlLocator.role("link", { name: "Chats, 1 unread" }), Locator.attr("title"))
      s.expect(chats).toHaveAttribute("href", AppRoute.Home.href())
      s.expect(chats).toHaveAttribute("aria-current", false)
      s.expect(Locator.and(HtmlLocator.role("link", { name: "Inbox" }), Locator.attr("title"))).toHaveAttribute(
        "aria-current",
        "page",
      )
      // The peek's rows: the search and New fill the toggle's row (shown by CSS on hover), the account stays at the foot.
      s.expect(Locator.inside(pane, HtmlLocator.role("searchbox", { name: "Find a chat or Group" }))).toExist()
      s.expect(Locator.inside(pane, HtmlLocator.role("button", { name: "New Chat, Group or Bot" }))).toExist()
      s.expect(Locator.inside(pane, Locator.attr("data-account-trigger"))).toExist()
      // No second title: the rail's Chats row names it.
      s.expect(HtmlLocator.role("heading", { name: "Chats" })).toBeAbsent()
    }),
  )

  it.effect("the full list has no rail rows: Inbox is the header's count", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      s.given(signedIn(AppRoute.Home()))
      s.expect(Locator.and(HtmlLocator.role("link", { name: /^Chats/ }), Locator.attr("title"))).toBeAbsent()
    }),
  )
})
