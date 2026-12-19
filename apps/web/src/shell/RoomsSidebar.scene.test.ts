import type { PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../app/App.ts"
import * as C from "../app/commands.ts"
import { Message } from "../app/messages.ts"
import { initialModel, type Model } from "../app/model.ts"
import { AppRoute } from "../app/route.ts"
import { ackComposers } from "../features/conversation/editor.testing.ts"
import { permitted } from "../app/permissions.testing.ts"

const ali = {
  person: { id: "p_ali", handle: "ali", displayName: "Ali", avatarColor: "#0f766e", createdAt: 0 },
  status: { presence: "online", dnd: false, custom: null },
} as unknown as PersonWithStatus
const room = (id: string, name: string, sectionId: string | null, position: number) => ({
  room: { id, groupId: "g1", sectionId, conversationId: `c_${id}`, name, topic: null, position, kind: "chat" },
  unread: false,
  mentioned: false,
})
const group = {
  group: { id: "g1", name: "Team", ownerId: "p_ali", photoUpdatedAt: null, createdAt: 0 },
  sections: [{ id: "s1", groupId: "g1", name: "Engineering", position: 0 }],
  rooms: [room("r1", "general", null, 0), room("r2", "releases", "s1", 1), room("r3", "bugs", "s1", 2)],
  members: [{ memberId: "p_ali", role: "owner" }],
  me: { memberId: "p_ali", role: "owner" },
}
const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const
const route = AppRoute.Group({ params: { groupId: "g1" } })
const signedIn = (): Model => {
  const m = initialModel({ ...props, route })
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: { ...m.store, me: ali, groups: permitted({ g1: group } as never) },
  }
}

const rooms = HtmlLocator.role("navigation", { name: /rooms/i })
const roomLink = (name: string) => Locator.inside(rooms, HtmlLocator.role("link", { name: `#${name}` }))

describe("the Group card", () => {
  it.effect("its rooms column has the Group, ⋯ and Back to the chat list, and no room search", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(signedIn())
      const column = Locator.attr("data-pane", "rooms")
      s.expect(
        Locator.inside(
          column,
          Locator.and(HtmlLocator.role("link", { name: "Back to chats" }), Locator.attr("title", "Back to chats")),
        ),
      ).toHaveAttribute("href", AppRoute.Home.href())
      s.expect(
        Locator.inside(
          column,
          HtmlLocator.role("button", { name: "Group settings" }).pipe((l) => Locator.and(l, Locator.tag("button"))),
        ),
      ).toExist()
      s.expect(HtmlLocator.role("searchbox", { name: "Search rooms" })).toBeAbsent()
      for (const r of ["general", "releases", "bugs"]) s.expect(roomLink(r)).toExist()
    }),
  )

  it.effect("the chat list sits beside the rooms; closed, only the rooms show and their header reopens it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(signedIn())
      const list = Locator.attr("data-pane", "list")
      const rooms = Locator.attr("data-pane", "rooms")
      s.expect(list).toExist()
      s.expect(rooms).toExist()
      s.click(HtmlLocator.role("button", { name: "Hide the chat list (⌘B)" }))
      s.expectExact(C.SaveListPinned.make({ pinned: false })).resolve(C.SaveListPinned, Message.Ignored())
      s.expect(list).toBeAbsent()
      s.expect(rooms).toExist()
      // The card (rooms column) is the first pane, not the main one.
      s.expect(Locator.and(Locator.attr("data-pane", "main"), Locator.attr("data-list-closed"))).toBeAbsent()
      const card = Locator.and(Locator.className("group-card"), Locator.attr("data-list-closed"))
      s.click(Locator.inside(card, HtmlLocator.role("button", { name: "Show the chat list (⌘B)" })))
      s.expectExact(C.SaveListPinned.make({ pinned: true })).resolve(C.SaveListPinned, Message.Ignored())
      s.expect(list).toExist()
    }),
  )

  it.effect("phone: a Group shows its rooms; a room's link opens the room itself, not the list", () =>
    Effect.gen(function* () {
      const phone = { ...props, windowWidth: 390, mobile: true }
      const s = yield* HtmlScene.make(App, { ...phone, route })
      ackComposers(s, { ...signedIn(), mobile: true })
      s.expect(Locator.attr("data-show")).toHaveAttribute("data-show", "rooms")
      const room = AppRoute.Room({ params: { groupId: "g1", roomId: "r2" } })
      ackComposers(s, { ...signedIn(), mobile: true, route: room })
      s.expect(Locator.attr("data-show")).toHaveAttribute("data-show", "main")
    }),
  )
})
