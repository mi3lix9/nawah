import type { PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../app/App.ts"
import { initialModel, type Model } from "../app/model.ts"
import { AppRoute } from "../app/route.ts"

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
    store: { ...m.store, me: ali, groups: { g1: group } as never },
  }
}

const rooms = HtmlLocator.role("navigation", { name: /rooms/i })
const roomLink = (name: string) => Locator.inside(rooms, HtmlLocator.role("link", { name: `#${name}` }))
const search = HtmlLocator.role("searchbox", { name: "Search rooms" })

describe("the Group card", () => {
  it.effect("its head has the Group, ⋯, Back to the chat list and a room search", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(signedIn())
      s.expect(
        Locator.and(HtmlLocator.role("link", { name: "Back to chats" }), Locator.attr("title", "Back to chats")),
      ).toHaveAttribute("href", AppRoute.Home.href())
      s.expect(
        HtmlLocator.role("button", { name: "Group settings" }).pipe((l) => Locator.and(l, Locator.tag("button"))),
      ).toExist()
      s.expect(search).toHaveValue("")
      for (const r of ["general", "releases", "bugs"]) s.expect(roomLink(r)).toExist()
    }),
  )

  it.effect("the search keeps the rooms whose name has it, hides empty sections, and says when none match", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(signedIn())
      s.type(search, "REL")
      s.expect(roomLink("releases")).toExist()
      s.expect(roomLink("general")).toBeAbsent()
      s.expect(roomLink("bugs")).toBeAbsent()
      s.type(search, "zzz")
      s.expect(Locator.and(HtmlLocator.role("status"), Locator.text("No rooms match"))).toExist()
      s.expect(HtmlLocator.role("button", { name: "Engineering" })).toBeAbsent()
    }),
  )

  it.effect("a search typed in another Group doesn't filter this one's rooms", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = signedIn()
      s.given({ ...m, ui: { ...m.ui, roomFilter: { groupId: "g2", text: "zzz" } } })
      s.expect(search).toHaveValue("")
      for (const r of ["general", "releases", "bugs"]) s.expect(roomLink(r)).toExist()
      s.type(search, "bug")
      s.expect(roomLink("bugs")).toExist()
      s.expect(roomLink("general")).toBeAbsent()
    }),
  )

  it.effect("phone: a Group shows its rooms; a room's link opens the room itself, not the list", () =>
    Effect.gen(function* () {
      const phone = { ...props, windowWidth: 390, mobile: true }
      const s = yield* HtmlScene.make(App, { ...phone, route })
      s.given({ ...signedIn(), mobile: true })
      s.expect(Locator.attr("data-show")).toHaveAttribute("data-show", "rooms")
      const room = AppRoute.Room({ params: { groupId: "g1", roomId: "r2" } })
      s.given({ ...signedIn(), mobile: true, route: room })
      s.expect(Locator.attr("data-show")).toHaveAttribute("data-show", "main")
    }),
  )
})
