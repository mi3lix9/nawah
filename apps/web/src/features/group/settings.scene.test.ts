import type { PersonWithStatus } from "@nawah/contracts"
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

const person = (id: string, name: string) =>
  ({
    person: { id, handle: id.slice(2), displayName: name, avatarColor: "#0f766e", photoUpdatedAt: null, createdAt: 0 },
    status: { presence: "online", dnd: false, custom: null },
  }) as unknown as PersonWithStatus
const ali = person("p_ali", "Ali")
const mama = person("p_mama", "Mama")

const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const
const route = AppRoute.Group({ params: { groupId: "g1" } })
const T0 = 1_760_000_000_000

const room = (n: number) => ({
  room: {
    id: `r${n}`,
    groupId: "g1",
    sectionId: null,
    conversationId: `c${n}`,
    name: n === 1 ? "general" : "plans",
    topic: null,
    position: n,
    kind: "chat",
  },
  unread: false,
  mentioned: false,
})

/** Ali in the Family Group with `rooms` rooms, as `role`. */
const family = (
  o: { role?: "owner" | "admin" | "member"; rooms?: number; photo?: boolean; ui?: Partial<Model["ui"]> } = {},
): Model => {
  const m = initialModel({ ...props, route })
  const role = o.role ?? "admin"
  const photoUpdatedAt = o.photo ? T0 : null
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: {
      ...m.store,
      me: ali,
      groups: {
        g1: {
          group: { id: "g1", name: "Family", ownerId: "p_mama", photoUpdatedAt, createdAt: 0 },
          sections: [],
          rooms: Array.from({ length: o.rooms ?? 1 }, (_, i) => room(i + 1)),
          members: [
            { groupId: "g1", memberId: "p_mama", role: "owner", joinedAt: 0 },
            { groupId: "g1", memberId: "p_ali", role, joinedAt: 0 },
          ],
          me: { groupId: "g1", memberId: "p_ali", role, joinedAt: 0 },
        } as never,
      },
      conversations: {
        c1: {
          conversation: { id: "c1", kind: "room", roomId: "r1", groupId: "g1", botId: null, createdAt: 0 },
          members: { people: [ali, mama], bots: [] },
          lastReadSeq: 0,
        } as never,
      },
      messages: { c1: [] },
    },
    ui: { ...m.ui, photos: o.photo ? { [`g1:${T0}`]: "blob:photo" } : {}, ...o.ui },
  }
}
const settings = (o: Parameters<typeof family>[0] = {}) =>
  family({
    ...o,
    ui: {
      sheet: {
        _tag: "GroupSettings",
        groupId: "g1",
        name: "Family",
        members: { people: [mama, ali], bots: [] },
        error: null,
      },
      ...o.ui,
    },
  })

const menuButton = HtmlLocator.role("button", { name: "Group menu" })
const menu = HtmlLocator.role("menu", { name: "Group menu" })
const item = (name: string) => HtmlLocator.role("menuitem", { name })
const sidebar = HtmlLocator.role("complementary", { name: "Family rooms" })
const dialog = HtmlLocator.role("dialog", { name: "Group settings" })

describe("New (Groups only)", () => {
  it.effect("has no Group chat; New Group takes a name, people and a first room named general", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      const m = family()
      s.given({ ...m, route: AppRoute.Home(), ui: { ...m.ui, newOpen: true, newKind: "group" } })
      s.expect(HtmlLocator.role("tab", { name: "Group chat" })).toBeAbsent()
      s.expect(Locator.text("Group chat")).toBeAbsent()
      s.expect(HtmlLocator.role("tab", { name: "Group" })).toHaveAttribute("aria-selected", "true")
      s.expect(HtmlLocator.role("textbox", { name: "Group name" })).toExist()
      s.expect(HtmlLocator.role("textbox", { name: "First room" })).toHaveValue("general")
      s.expect(HtmlLocator.role("searchbox", { name: "Search people" })).toExist()
      s.type(HtmlLocator.role("textbox", { name: "Group name" }), "Trip")
      s.click(HtmlLocator.role("button", { name: "Create Group" }))
        .expectExact(C.CreateGroup)
        .resolve(C.CreateGroup, Message.Ignored())
    }),
  )
})

describe("one-room Group", () => {
  it.effect("opens straight into its room without the rooms sidebar; the header has the photo, name and menu", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, family({ photo: true }))
      s.expect(sidebar).toBeAbsent()
      s.expect(HtmlLocator.role("heading", { name: "Family" })).toExist()
      s.click(menuButton)
      s.expect(menu).toExist()
      for (const name of ["Settings", "Add room", "Invite people", "Add Bot", "Leave Group"])
        s.expect(item(name)).toExist()
    }),
  )

  it.effect("with 2 rooms the sidebar shows, and its Group menu has Settings", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, family({ rooms: 2 }))
      s.expect(sidebar).toExist()
      s.click(menuButton)
      s.click(item("Settings")).expectExact(C.LoadMembers)
      s.expect(dialog).toExist()
      s.resolve(C.LoadMembers, Message.LoadedMembers({ groupId: "g1", members: { people: [mama, ali], bots: [] } }))
      s.expect(HtmlLocator.role("listitem", { name: /Mama/ })).toHaveText(/Owner/)
    }),
  )
})

describe("Group settings popup", () => {
  it.effect("an admin renames the Group", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "admin" }))
      const name = HtmlLocator.role("textbox", { name: "Group name" })
      s.expect(name).toHaveValue("Family")
      s.expect(HtmlLocator.label("Change photo")).toExist()
      s.type(name, "Home")
        .click(HtmlLocator.role("button", { name: "Save name" }))
        .expectExact(C.UpdateGroup)
      const home = { id: "g1", name: "Home", ownerId: "p_mama", photoUpdatedAt: null, createdAt: 0 } as never
      s.resolve(C.UpdateGroup, Message.SavedGroup({ group: home }))
      s.expect(name).toHaveValue("Home")
      s.expect(HtmlLocator.role("button", { name: "Save name" })).toBeDisabled()
    }),
  )

  it.effect("a member sees it read-only: no name field, no photo buttons, but the members with roles", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "member", photo: true }))
      s.expect(HtmlLocator.role("textbox", { name: "Group name" })).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Save name" })).toBeAbsent()
      s.expect(Locator.text("Change photo")).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Remove photo" })).toBeAbsent()
      s.expect(HtmlLocator.role("listitem", { name: /Mama/ })).toHaveText(/Owner/)
      s.expect(HtmlLocator.role("listitem", { name: /Ali/ })).toHaveText(/Member/)
    }),
  )

  it.effect("a set photo shows as the image, with Remove photo for an admin", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "owner", photo: true }))
      s.expect(HtmlLocator.role("img", { name: "Family photo" })).toHaveAttribute("src", "blob:photo")
      s.expect(HtmlLocator.role("button", { name: "Remove photo" })).toExist()
    }),
  )

  it.effect("choosing a photo uploads it, and the no-bucket error shows inline", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "owner" }))
      s.change(HtmlLocator.label("Change photo"), { files: [new File(["x"], "me.png", { type: "image/png" })] })
      s.expectExact(C.SetGroupPhoto)
      s.resolve(C.SetGroupPhoto, Message.FailedGroupSettings({ reason: "Group photos need a bucket (S3_*)" }))
      s.expect(dialog).toExist()
      s.expect(HtmlLocator.role("alert")).toHaveText("Group photos need a bucket (S3_*)")
    }),
  )

  it.effect("quick actions: a member gets Invite, Add Bot and Leave but not Add room; Leave closes the popup", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "member" }))
      s.expect(Locator.text("2 members · 2 online")).toExist()
      s.expect(HtmlLocator.role("button", { name: "Invite" })).toExist()
      s.expect(HtmlLocator.role("button", { name: "Add Bot" })).toExist()
      s.expect(HtmlLocator.role("button", { name: "Add room" })).toBeAbsent()
      s.click(HtmlLocator.role("button", { name: "Leave" }))
        .expectExact(C.Leave)
        .resolve(C.Leave, Message.Ignored())
      s.expect(dialog).toBeAbsent()
    }),
  )

  it.effect("the owner has Add room and no Leave", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "owner" }))
      s.expect(HtmlLocator.role("button", { name: "Add room" })).toExist()
      s.expect(HtmlLocator.role("button", { name: "Leave" })).toBeAbsent()
    }),
  )
})
