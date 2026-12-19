// Select messages, Telegram-style (SPEC decision 13): what's on screen.
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Menu as KitMenu, MenuEvents } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import { type Model, Sheet } from "../../app/model.ts"
import { ackComposers } from "./editor.testing.ts"
import { inRoom, msg, props, route } from "./frame.testing.ts"
import { permitted } from "../../app/permissions.testing.ts"

const messages = [
  msg({ id: "m1", seq: 1, body: "first" }),
  msg({ id: "m2", seq: 2, body: "from Cy", authorId: "p_cy" }),
  msg({ id: "m3", seq: 3, body: "third" }),
]
const menu = HtmlLocator.role("menu", { name: "Message actions" })
const bar = Locator.attr("data-select-bar")
const inBar = (name: string) => Locator.inside(bar, HtmlLocator.role("button", { name }))
const row = (id: string) => Locator.attr("data-message-id", id)
const selecting = (ids: Array<string>, o: Partial<Model["ui"]> = {}) =>
  inRoom({ messages, ui: { selecting: { pane: "main", where: "c1", ids }, ...o } })
const asMember = (m: Model): Model => {
  const g = m.store.groups["g1"]!
  return { ...m, store: { ...m.store, groups: permitted({ g1: { ...g, me: { ...g.me, role: "member" } } }) } }
}

describe("select messages", () => {
  it.effect("a message's menu has Forward and Select; Select turns the header into the selection bar", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, inRoom({ messages, ui: { menuFor: "m2" } }))
      s.expect(Locator.inside(menu, HtmlLocator.role("menuitem", { name: "Forward" }))).toExist()
      s.expect(Locator.inside(menu, HtmlLocator.role("menuitem", { name: "Select" }))).toExist()
      s.childEmit(KitMenu, "msg-main-m2", MenuEvents.Picked({ value: "select" }))
      s.expect(Locator.attr("data-select-count")).toHaveText("1 selected")
      s.expect(Locator.attr("data-crumbs")).toBeAbsent()
      s.expect(row("m2")).toHaveAttribute("aria-selected", "true")
      s.expect(row("m1")).toHaveAttribute("aria-selected", "false")
    }),
  )

  it.effect("a click on a row toggles it; the bar counts; Cancel ends it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, selecting(["m1"]))
      s.click(row("m3"))
      s.expect(Locator.attr("data-select-count")).toHaveText("2 selected")
      s.expect(Locator.inside(row("m3"), Locator.attr("data-check", "on"))).toExist()
      // No hover bar or menu while selecting.
      s.expect(HtmlLocator.role("button", { name: "More actions" })).toBeAbsent()
      s.click(inBar("Cancel selection"))
      s.expect(bar).toBeAbsent()
      s.expect(Locator.attr("data-check")).toBeAbsent()
    }),
  )

  it.effect("Copy, Forward and Delete as owner; a plain member with someone else's message has no Delete", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, selecting(["m1", "m2"]))
      s.expect(inBar("Copy")).toExist()
      s.expect(inBar("Forward")).toExist()
      s.expect(inBar("Delete")).toExist()
      ackComposers(s, asMember(selecting(["m1", "m2"])))
      s.expect(inBar("Copy")).toExist()
      s.expect(inBar("Delete")).toBeAbsent()
      ackComposers(s, asMember(selecting(["m1", "m3"])))
      s.expect(inBar("Delete")).toExist()
    }),
  )

  it.effect("Delete asks: 'Delete 2 messages?'", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, selecting(["m1", "m3"], { sheet: Sheet.DeleteMessages({ ids: ["m1", "m3"] }) }))
      const dialog = HtmlLocator.role("dialog", { name: "Delete 2 messages?" })
      s.expect(dialog).toExist()
      s.expect(Locator.inside(dialog, HtmlLocator.role("button", { name: "Delete" }))).toExist()
    }),
  )

  it.effect("the Forward picker: sender names shown by default, Hide picks hiding, Rooms listed", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = inRoom({ messages, ui: { sheet: Sheet.Forward({ ids: ["m1"], query: "", hideSender: false }) } })
      ackComposers(s, {
        ...m,
        store: {
          ...m.store,
          home: [
            {
              type: "group",
              group: m.store.groups["g1"]!.group,
              unreadRooms: 0,
              mentioned: false,
              singleRoomConversationId: null,
              lastActivityAt: 0,
            },
          ] as never,
        },
      })
      const dialog = HtmlLocator.role("dialog", { name: "Forward to…" })
      s.expect(Locator.inside(dialog, HtmlLocator.role("radio", { name: "Show sender names" }))).toHaveAttribute(
        "aria-checked",
        "true",
      )
      s.click(HtmlLocator.role("radio", { name: "Hide sender names" }))
      s.expect(HtmlLocator.role("radio", { name: "Hide sender names" })).toHaveAttribute("aria-checked", "true")
      s.expect(Locator.attr("data-forward-to", "c2")).toHaveText("randomTeam")
    }),
  )

  it.effect("a forwarded copy says who it's from, at the top of its bubble", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, inRoom({ messages: [msg({ id: "f1", seq: 1, body: "copy", forwardedFrom: "p_cy" })] }))
      s.expect(Locator.inside(row("f1"), Locator.attr("data-forwarded"))).toHaveText("Forwarded fromCy")
      s.expect(Locator.inside(row("f1"), HtmlLocator.role("button", { name: "Cy's profile" }))).toExist()
    }),
  )
})
