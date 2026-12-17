import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import { AppRoute } from "../../app/route.ts"
import { ackComposers } from "./editor.testing.ts"
import { inRoom, msg, props, route } from "./frame.testing.ts"

const panel = Locator.attr("data-members-panel")
const inPanel = (l: Locator.Locator) => Locator.inside(panel, l)
const toggle = Locator.attr("data-members-toggle")
const row = (id: string) => Locator.attr("data-member", id)

describe("members panel", () => {
  it.effect("shows sections with counts, dims who's offline, tags Bots, and shows a custom status", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, inRoom())
      s.expect(panel).toHaveAttribute("data-members-panel", "docked")
      s.expect(inPanel(Locator.text("Admins — 1", { exact: true }))).toExist()
      s.expect(inPanel(Locator.text("Away — 1", { exact: true }))).toExist()
      s.expect(inPanel(Locator.text("Online — 1", { exact: true }))).toBeAbsent()
      s.expect(inPanel(Locator.text("Bots — 1", { exact: true }))).toExist()
      s.expect(inPanel(Locator.text("Offline — 2", { exact: true }))).toExist()
      s.expect(row("p_ben")).toHaveAttribute("data-dim", "true")
      s.expect(row("p_ali")).toHaveAttribute("data-dim", false)
      // A Bot that's off reads as offline too.
      s.expect(row("b_atlas")).toHaveAttribute("data-dim", "true")
      s.expect(Locator.inside(row("b_atlas"), Locator.text("BOT", { exact: true }))).toExist()
      s.expect(Locator.inside(row("p_cy"), Locator.text("🚀 Shipping", { exact: true }))).toExist()
      s.expect(toggle).toHaveAttribute("aria-label", "Members, 5")
      s.expect(toggle).toHaveAttribute("aria-pressed", "true")
    }),
  )

  it.effect("gives way to an open thread, and the toggle says it's off", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, inRoom({ ui: { threadRootId: "m1" } }))
      s.expect(panel).toBeAbsent()
      s.expect(toggle).toHaveAttribute("aria-pressed", "false")
    }),
  )

  it.effect("a person's card has their @handle and Message; mine has no Message", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const card = HtmlLocator.role("dialog", { name: "Cy" })
      ackComposers(s, inRoom({ ui: { memberCard: { id: "p_cy", y: 100 } } }))
      s.expect(Locator.inside(card, Locator.text("@cy", { exact: true }))).toExist()
      s.expect(Locator.inside(card, HtmlLocator.role("button", { name: "Message" }))).toExist()
      ackComposers(s, inRoom({ ui: { memberCard: { id: "p_ali", y: 100 } } }))
      s.expect(
        Locator.inside(HtmlLocator.role("dialog", { name: "Ali" }), HtmlLocator.role("button", { name: "Message" })),
      ).toBeAbsent()
    }),
  )
})

describe("top bar", () => {
  it.effect("the title stays the room while a thread is open: the rooms sidebar names the thread", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const crumbs = Locator.attr("data-crumbs")
      ackComposers(s, inRoom())
      s.expect(crumbs).toHaveText("founders")
      ackComposers(
        s,
        inRoom({
          ui: { threadRootId: "m1" },
          messages: [msg({ id: "m1", seq: 1, threadTitle: "Release plan", replyCount: 1 })],
        }),
      )
      s.expect(crumbs).toHaveText("founders")
      s.expect(Locator.attr("data-crumb", "thread")).toBeAbsent()
    }),
  )

  it.effect("the room's title opens its settings", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, inRoom())
      s.click(Locator.inside(Locator.attr("data-title"), HtmlLocator.role("button", { name: /founders/ })))
      s.expect(HtmlLocator.role("form", { name: "Room settings" })).toExist()
    }),
  )

  it.effect("search says where it looks; on a phone it's an icon until opened", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, inRoom())
      s.expect(HtmlLocator.role("searchbox", { name: "Search #founders" })).toExist()
      ackComposers(s, inRoom({ mobile: true, windowWidth: 390 }))
      s.expect(Locator.inside(Locator.attr("data-header-actions"), HtmlLocator.role("searchbox"))).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Search #founders" })).toExist()
    }),
  )

  it.effect("shows hits with the words marked, a thread reply tagged, and says when there are none", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const results = HtmlLocator.role("region", { name: "Search results" })
      const hits = [
        msg({ id: "h1", seq: 3, body: "Launch on Friday" }),
        msg({ id: "h2", seq: 4, body: "launch moved", threadRootId: "m1" }),
      ]
      ackComposers(s, inRoom({ ui: { search: { conversationId: "c1", query: "launch", results: hits, open: true } } }))
      s.expect(Locator.inside(results, Locator.text("2 messages", { exact: true }))).toExist()
      s.expect(
        Locator.inside(results, Locator.and(Locator.tag("mark"), Locator.text("Launch", { exact: true }))),
      ).toExist()
      s.expect(
        Locator.inside(Locator.attr("data-result", "h2"), Locator.text("In a thread", { exact: true })),
      ).toExist()
      ackComposers(s, inRoom({ ui: { search: { conversationId: "c1", query: "zzz", results: [], open: true } } }))
      s.expect(Locator.inside(results, Locator.text("No messages with “zzz”", { exact: true }))).toExist()
    }),
  )

  it.effect("a 1:1 chat has search but no Members button", () =>
    Effect.gen(function* () {
      const chatRoute = AppRoute.Conversation({ params: { conversationId: "c1" } })
      const s = yield* HtmlScene.make(App, { ...props, route: chatRoute })
      const m = inRoom()
      const c1 = m.store.conversations["c1"]!
      ackComposers(s, {
        ...m,
        route: chatRoute,
        store: {
          ...m.store,
          conversations: {
            c1: { ...c1, conversation: { ...c1.conversation, kind: "chat", groupId: null, roomId: null } },
          },
        },
      })
      s.expect(toggle).toBeAbsent()
      s.expect(panel).toBeAbsent()
      s.expect(HtmlLocator.role("searchbox", { name: "Search this chat" })).toExist()
    }),
  )

  it.effect("a sender's photo or name opens their profile, with Message, @handle and Groups in common", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const profile = Locator.attr("data-profile", "p_cy")
      ackComposers(s, inRoom({ messages: [msg({ id: "m1", seq: 1, authorId: "p_cy" })] }))
      s.click(Locator.inside(Locator.attr("data-avatar-slot"), Locator.attr("data-sender-open", "p_cy")))
      s.expect(Locator.inside(profile, HtmlLocator.role("button", { name: "Message" }))).toExist()
      s.expect(Locator.inside(profile, Locator.text("@cy", { exact: true }))).toExist()
      s.expect(Locator.inside(profile, HtmlLocator.role("link", { name: /Team/ }))).toExist()
      s.expect(row("p_cy")).toHaveAttribute("aria-expanded", "false")
    }),
  )

  it.effect("a sender's hover card floats with no scrim, and its name opens the profile", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, inRoom({ ui: { memberCard: { id: "p_cy", x: 300, y: 200 } } }))
      s.expect(Locator.attr("data-sender-card")).toExist()
      s.expect(Locator.attr("data-members-scrim")).toBeAbsent()
      s.click(Locator.inside(Locator.attr("data-sender-card"), HtmlLocator.role("button", { name: "Cy's profile" })))
      s.expect(Locator.attr("data-sender-card")).toBeAbsent()
      s.expect(Locator.attr("data-profile", "p_cy")).toExist()
    }),
  )
})
