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
    icon: n === 2 ? "📅" : null,
    position: n,
    kind: "chat",
  },
  unread: false,
  mentioned: false,
})

/** Ali in the Family Group with `rooms` rooms, as `role`. */
const family = (
  o: {
    role?: "owner" | "admin" | "member"
    rooms?: number
    photo?: boolean
    sections?: ReadonlyArray<{ id: string; groupId: string; name: string; position: number }>
    ui?: Partial<Model["ui"]>
  } = {},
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
          sections: o.sections ?? [],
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

/** The Group's photo and name in the header: one button that opens Group settings. */
const title = HtmlLocator.role("button", { name: /^Family/ })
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
  it.effect(
    "opens straight into its room without the rooms sidebar; the name opens Group settings, no menu arrow",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(App, { ...props, route })
        ackComposers(s, family({ photo: true }))
        s.expect(sidebar).toBeAbsent()
        s.expect(HtmlLocator.role("button", { name: "Group menu" })).toBeAbsent()
        s.click(title).expectExact(C.LoadMembers)
        s.expect(dialog).toExist()
        s.resolve(C.LoadMembers, Message.LoadedMembers({ groupId: "g1", members: { people: [mama, ali], bots: [] } }))
      }),
  )

  it.effect("with 2 rooms the sidebar shows; its header opens Group settings, which lists the rooms and members", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, family({ rooms: 2 }))
      s.expect(sidebar).toExist()
      s.click(title).expectExact(C.LoadMembers)
      s.expect(dialog).toExist()
      s.resolve(C.LoadMembers, Message.LoadedMembers({ groupId: "g1", members: { people: [mama, ali], bots: [] } }))
      s.expect(HtmlLocator.role("listitem", { name: /Mama/ })).toHaveText(/Owner/)
      // An admin's room rows open the room's settings; the sidebar opens the room.
      const rooms = HtmlLocator.role("region", { name: "Rooms" })
      s.expect(Locator.inside(rooms, HtmlLocator.role("button", { name: "Edit #general" }))).toExist()
      s.expect(Locator.inside(rooms, HtmlLocator.role("button", { name: "Edit #plans" }))).toHaveText(/📅/)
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

  it.effect("a member gets one Add people or Bots, no Add room, and Leave Group; Leave closes the popup", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "member" }))
      s.expect(Locator.text("2 members · 2 online")).toExist()
      s.expect(HtmlLocator.role("button", { name: "Invite" })).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Add Bot" })).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Add room" })).toBeAbsent()
      s.click(HtmlLocator.role("button", { name: "Leave Group" }))
        .expectExact(C.Leave)
        .resolve(C.Leave, Message.Ignored())
      s.expect(dialog).toBeAbsent()
    }),
  )

  it.effect("Add people or Bots opens one sheet that makes an invite link and lists my Bots", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "member" }))
      s.click(HtmlLocator.role("button", { name: "Add people or Bots" }))
        .expectExact(C.CreateInvite, C.LoadMePage)
        .resolve(C.LoadMePage, Message.Ignored())
        .resolve(C.CreateInvite, Message.Ignored())
      s.expect(HtmlLocator.role("dialog", { name: "Add people or Bots" })).toExist()
      s.expect(HtmlLocator.role("region", { name: "Invite people" })).toHaveText(/Making a link/)
      s.expect(HtmlLocator.role("region", { name: "Add Bot" })).toHaveText(/no Bots yet/)
    }),
  )

  it.effect("the owner has Add room and no Leave", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "owner" }))
      s.expect(HtmlLocator.role("button", { name: "Add room" })).toExist()
      s.expect(HtmlLocator.role("button", { name: "Leave Group" })).toBeAbsent()
    }),
  )
})

describe("rooms and sections in Group settings", () => {
  const team = [{ id: "s1", groupId: "g1", name: "Team", position: 1 }]
  const editRoom = (name: string) => HtmlLocator.role("button", { name: `Edit #${name}` })

  it.effect("the sidebar shows a room's icon instead of #", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, family({ rooms: 2 }))
      s.expect(HtmlLocator.role("link", { name: "#plans" })).toHaveText(/📅/)
    }),
  )

  it.effect("an admin edits a room: icon and section, saved, then back to Group settings", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ rooms: 2, sections: team }))
      s.click(editRoom("general"))
      const sheet = HtmlLocator.role("dialog", { name: "#general" })
      s.expect(sheet).toExist()
      s.click(HtmlLocator.role("button", { name: "🚀" }))
      s.expect(HtmlLocator.role("button", { name: "🚀" })).toHaveAttribute("aria-pressed", "true")
      s.change(HtmlLocator.role("combobox", { name: "Section" }), { value: "s1" })
      s.click(HtmlLocator.role("button", { name: "Save" }))
        .expectExact(C.SaveRoom)
        .resolve(C.SaveRoom, Message.SavedGroupLayout({ groupId: "g1", busy: "save-room" }))
        .expectExact(C.LoadMembers)
        .resolve(C.LoadMembers, Message.LoadedMembers({ groupId: "g1", members: { people: [mama, ali], bots: [] } }))
      s.expect(dialog).toExist()
    }),
  )

  it.effect("Back from a room's settings returns to Group settings", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ rooms: 2 }))
      s.click(editRoom("plans"))
      s.click(HtmlLocator.role("button", { name: "Back" }))
        .expectExact(C.LoadMembers)
        .resolve(C.LoadMembers, Message.Ignored())
      s.expect(dialog).toExist()
    }),
  )

  it.effect("an admin adds a section, then renames and deletes one", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ sections: team }))
      s.expect(HtmlLocator.role("region", { name: "Team" })).toExist()
      s.click(HtmlLocator.role("button", { name: "Add section" }))
      s.type(HtmlLocator.role("textbox", { name: "Section name" }), "Fun")
      s.click(HtmlLocator.role("button", { name: "Add section" }))
        .expectExact(C.SaveSection)
        .resolve(C.SaveSection, Message.SavedGroupLayout({ groupId: "g1", busy: "save-section" }))
        .expectExact(C.LoadMembers)
        .resolve(C.LoadMembers, Message.Ignored())
      s.click(HtmlLocator.role("button", { name: "Edit section Team" }))
      s.expect(HtmlLocator.role("textbox", { name: "Section name" })).toHaveValue("Team")
      s.click(HtmlLocator.role("button", { name: "Delete section" }))
        .expectExact(C.DeleteSection)
        .resolve(C.DeleteSection, Message.Ignored())
    }),
  )

  it.effect("a member sees the rooms as links, with no editing", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "member", rooms: 2, sections: team }))
      s.expect(Locator.inside(dialog, HtmlLocator.role("link", { name: "#general" }))).toExist()
      s.expect(editRoom("general")).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Add section" })).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Edit section Team" })).toBeAbsent()
    }),
  )
})
