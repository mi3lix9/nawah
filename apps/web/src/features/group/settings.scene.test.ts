import type { PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { ackComposers } from "../conversation/editor.testing.ts"
import { permitted } from "../../app/permissions.testing.ts"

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
      groups: permitted({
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
      }),
      conversations: {
        c1: {
          conversation: { id: "c1", kind: "room", roomId: "r1", groupId: "g1", botId: null, createdAt: 0 },
          members: { people: [ali, mama], bots: [], guests: [], former: [] },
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
        members: { people: [mama, ali], bots: [], guests: [], former: [] },
        error: null,
      },
      ...o.ui,
    },
  })

/** The Group's photo and name in the header: one button that opens Group settings. */
const title = HtmlLocator.role("button", { name: /^Family/ })
const sidebar = HtmlLocator.role("complementary", { name: "Family rooms" })
const dialog = HtmlLocator.role("dialog", { name: "Group settings" })
const tab = (name: string) => Locator.inside(dialog, HtmlLocator.role("tab", { name: new RegExp(`^${name}`) }))
const panel = HtmlLocator.role("tabpanel")
const photoOptions = HtmlLocator.role("button", { name: "Photo options" })
const pen = HtmlLocator.role("button", { name: "Rename Group" })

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
        s.click(title)
          .expectExact(C.LoadMembers, C.LoadRoles)
          .resolve(C.LoadRoles, Message.LoadedRoles({ groupId: "g1", roles: [] }))
        s.expect(dialog).toExist()
        s.resolve(
          C.LoadMembers,
          Message.LoadedMembers({ groupId: "g1", members: { people: [mama, ali], bots: [], guests: [], former: [] } }),
        )
      }),
  )

  it.effect("with 2 rooms the sidebar shows; its header opens Group settings, which lists the rooms and members", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, family({ rooms: 2 }))
      s.expect(sidebar).toExist()
      s.click(Locator.inside(sidebar, title))
        .expectExact(C.LoadMembers, C.LoadRoles)
        .resolve(C.LoadRoles, Message.LoadedRoles({ groupId: "g1", roles: [] }))
      s.expect(dialog).toExist()
      s.resolve(
        C.LoadMembers,
        Message.LoadedMembers({ groupId: "g1", members: { people: [mama, ali], bots: [], guests: [], former: [] } }),
      )
      s.expect(HtmlLocator.role("listitem", { name: /Mama/ })).toHaveText(/Owner/)
      s.click(tab("Rooms"))
      s.expect(HtmlLocator.role("link", { name: "#general" })).toExist()
      s.expect(HtmlLocator.role("link", { name: "#plans" })).toHaveText(/📅/)
    }),
  )
})

describe("Group settings popup", () => {
  it.effect("an admin renames the Group in place: pen, type, Enter saves", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "admin", photo: true }))
      s.expect(photoOptions).toExist()
      const name = HtmlLocator.role("textbox", { name: "Group name" })
      s.expect(name).toBeAbsent()
      s.click(pen).expectExact(HtmlCommand.Select).resolve(HtmlCommand.Select, { found: true })
      s.expect(name).toHaveValue("Family")
      s.expect(HtmlLocator.role("button", { name: "Save name" })).toBeDisabled()
      s.type(name, "")
      s.expect(HtmlLocator.role("button", { name: "Save name" })).toBeDisabled()
      s.type(name, "Home")
      s.submit(HtmlLocator.role("form", { name: "Rename Group" })).expectExact(C.UpdateGroup)
      const home = { id: "g1", name: "Home", ownerId: "p_mama", photoUpdatedAt: null, createdAt: 0 } as never
      s.resolve(C.UpdateGroup, Message.SavedGroup({ group: home }))
      s.expect(name).toBeAbsent()
      s.expect(Locator.inside(dialog, Locator.text("Home"))).toExist()
    }),
  )

  it.effect("Escape cancels the rename and keeps the dialog open; a failed save shows inline", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "owner" }))
      const name = HtmlLocator.role("textbox", { name: "Group name" })
      s.click(pen).expectExact(HtmlCommand.Select).resolve(HtmlCommand.Select, { found: true })
      s.type(name, "Oops")
      s.keydown(name, "Escape")
      s.expect(name).toBeAbsent()
      s.expect(dialog).toExist()
      s.expect(Locator.inside(dialog, Locator.text("Family"))).toExist()
      s.click(pen).expectExact(HtmlCommand.Select).resolve(HtmlCommand.Select, { found: true })
      s.expect(name).toHaveValue("Family")
      s.type(name, "Home")
      s.submit(HtmlLocator.role("form", { name: "Rename Group" }))
        .expectExact(C.UpdateGroup)
        .resolve(C.UpdateGroup, Message.FailedGroupSettings({ reason: "Name taken" }))
      s.expect(HtmlLocator.role("alert")).toHaveText("Name taken")
      s.expect(name).toHaveValue("Home")
      s.click(HtmlLocator.role("button", { name: "Cancel" }))
      s.expect(name).toBeAbsent()
    }),
  )

  it.effect("a member sees it read-only: no pen, no name field, no photo buttons, but the members with roles", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "member", photo: true }))
      s.expect(pen).toBeAbsent()
      s.expect(HtmlLocator.role("textbox", { name: "Group name" })).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Save name" })).toBeAbsent()
      s.expect(photoOptions).toBeAbsent()
      s.expect(Locator.text("Change photo")).toBeAbsent()
      s.expect(HtmlLocator.role("listitem", { name: /Mama/ })).toHaveText(/Owner/)
      // Roles show as chips; a plain member has none, and no … menu to act on others.
      s.expect(HtmlLocator.role("button", { name: /Options for/ })).toBeAbsent()
    }),
  )

  it.effect("a set photo shows as the image; its menu has View, Change and Remove photo", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "owner", photo: true }))
      s.expect(HtmlLocator.role("img", { name: "Family photo" })).toHaveAttribute("src", "blob:photo")
      s.click(photoOptions)
      s.expect(HtmlLocator.role("menuitem", { name: "Change photo" })).toExist()
      s.click(HtmlLocator.role("menuitem", { name: "Remove photo" }))
        .expectExact(C.SetGroupPhoto)
        .resolve(C.SetGroupPhoto, Message.Ignored())
      s.click(photoOptions).click(HtmlLocator.role("menuitem", { name: "View photo" }))
      s.expect(HtmlLocator.role("dialog", { name: "Family" })).toExist()
    }),
  )

  it.effect("without a photo the photo is the file picker: no menu of one item", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "admin" }))
      s.expect(photoOptions).toBeAbsent()
      s.expect(HtmlLocator.label("Change photo")).toHaveAttribute("type", "file")
      s.expect(HtmlLocator.role("menu")).toBeAbsent()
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
      s.expect(Locator.text("2 members · 2 online · 1 room")).toExist()
      s.expect(HtmlLocator.role("button", { name: "Invite" })).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Add Bot" })).toBeAbsent()
      s.click(tab("Rooms"))
      s.expect(HtmlLocator.role("button", { name: "Add room" })).toBeAbsent()
      s.click(tab("Members"))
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
      s.click(tab("Rooms"))
      s.expect(HtmlLocator.role("button", { name: "Add room" })).toExist()
      s.click(tab("Members"))
      s.expect(panel).toHaveText(/Mama/)
      s.expect(HtmlLocator.role("button", { name: "Leave Group" })).toBeAbsent()
    }),
  )

  it.effect("has General, Members, Roles, Bans, Invites and Rooms; an old Settings tab value shows Members", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = settings({ role: "admin" })
      ackComposers(s, { ...m, ui: { ...m.ui, sheet: { ...(m.ui.sheet as object), tab: "settings" } as never } })
      s.expect(Locator.inside(dialog, HtmlLocator.role("tab"))).toHaveCount(6)
      s.expect(tab("Settings")).toBeAbsent()
      s.expect(tab("Members")).toHaveAttribute("aria-selected", "true")
      s.expect(HtmlLocator.role("searchbox", { name: "Search members" })).toExist()
    }),
  )

  it.effect("opens on Members; each tab shows its own content", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "admin", rooms: 2 }))
      s.expect(tab("Members")).toHaveAttribute("aria-selected", "true")
      s.expect(tab("Rooms")).toHaveAttribute("aria-selected", "false")
      s.expect(HtmlLocator.role("searchbox", { name: "Search members" })).toExist()
      s.expect(HtmlLocator.role("link", { name: "#general" })).toBeAbsent()
      s.click(tab("Rooms"))
      s.expect(tab("Rooms")).toHaveAttribute("aria-selected", "true")
      s.expect(HtmlLocator.role("link", { name: "#plans" })).toExist()
      s.expect(HtmlLocator.role("listitem", { name: /Mama/ })).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Leave Group" })).toBeAbsent()
      s.expect(HtmlLocator.role("searchbox", { name: "Search members" })).toBeAbsent()
    }),
  )

  it.effect("arrow keys move between tabs and wrap; Home and End jump; other keys do nothing", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      // A plain member: General, Members, Roles, Invites, Rooms (no Bans).
      ackComposers(s, settings({ role: "member" }))
      s.keydown(tab("Members"), "ArrowLeft").expectExact(HtmlCommand.Focus).resolve(HtmlCommand.Focus, { found: true })
      s.expect(tab("General")).toHaveAttribute("aria-selected", "true")
      s.expect(tab("General")).toHaveAttribute("tabindex", "0")
      s.expect(tab("Members")).toHaveAttribute("tabindex", "-1")
      s.keydown(tab("General"), "ArrowLeft").expectExact(HtmlCommand.Focus).resolve(HtmlCommand.Focus, { found: true })
      s.expect(tab("Rooms")).toHaveAttribute("aria-selected", "true")
      s.keydown(tab("Rooms"), "ArrowRight").expectExact(HtmlCommand.Focus).resolve(HtmlCommand.Focus, { found: true })
      s.expect(tab("General")).toHaveAttribute("aria-selected", "true")
      s.keydown(tab("General"), "End").expectExact(HtmlCommand.Focus).resolve(HtmlCommand.Focus, { found: true })
      s.expect(tab("Rooms")).toHaveAttribute("aria-selected", "true")
      s.keydown(tab("Rooms"), "Home").expectExact(HtmlCommand.Focus).resolve(HtmlCommand.Focus, { found: true })
      s.expect(tab("General")).toHaveAttribute("aria-selected", "true")
      s.keydown(tab("General"), "End").expectExact(HtmlCommand.Focus).resolve(HtmlCommand.Focus, { found: true })
      s.expect(tab("Rooms")).toHaveAttribute("aria-selected", "true")
      s.keydown(tab("Rooms"), "a").expectIgnored()
      s.expect(tab("Rooms")).toHaveAttribute("aria-selected", "true")
    }),
  )

  it.effect("member search filters by name or @handle and says when no one matches", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings())
      const search = HtmlLocator.role("searchbox", { name: "Search members" })
      s.type(search, "MAM")
      s.expect(HtmlLocator.role("listitem", { name: /Mama/ })).toExist()
      s.expect(HtmlLocator.role("listitem", { name: /Ali/ })).toBeAbsent()
      s.type(search, "zzz")
      s.expect(HtmlLocator.role("status")).toHaveText("No one matches “zzz”.")
      s.type(search, "")
      s.expect(HtmlLocator.role("listitem", { name: /Ali/ })).toExist()
    }),
  )
})

describe("Group settings Rooms tab", () => {
  // Pinned to #general, so moving rooms around doesn't change the open room behind the dialog.
  const route = AppRoute.Room({ params: { groupId: "g1", roomId: "r1" } })
  const roomsTab = (o: Parameters<typeof family>[0] = {}) => {
    const m = settings({ rooms: 2, ...o })
    const view = m.store.groups["g1"]!
    const plans = { id: "s1", groupId: "g1", name: "Plans", position: 1 } as never
    return {
      ...m,
      route,
      store: { ...m.store, groups: permitted({ g1: { ...view, sections: [plans] } }) },
      ui: { ...m.ui, sheet: { ...(m.ui.sheet as object), tab: "rooms" } as never },
    } as Model
  }
  /** Room n (r1 is #general, r2 #plans) as the server returns it after a save. */
  const room = (n: 1 | 2, name: string, sectionId: string | null, position: number, topic: string | null = null) =>
    ({ id: `r${n}`, groupId: "g1", sectionId, conversationId: `c${n}`, name, topic, position, kind: "chat" }) as never
  const options = (name: string) => HtmlLocator.role("button", { name: `Options for #${name}` })

  it.effect("a member sees no Add Section, no room menus (deny)", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, roomsTab({ role: "member" }))
      s.expect(HtmlLocator.role("link", { name: "#general" })).toExist()
      s.expect(HtmlLocator.role("button", { name: "Add section" })).toBeAbsent()
      s.expect(options("general")).toBeAbsent()
      // An empty Section is hidden from those who can't fill it.
      s.expect(HtmlLocator.role("region", { name: "Plans" })).toBeAbsent()
    }),
  )

  it.effect("an admin adds a Section inline: Escape cancels, Enter saves, it appears as a header with its count", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, roomsTab({ role: "admin" }))
      s.expect(HtmlLocator.role("region", { name: "Plans" })).toHaveText(/Plans · 0/)
      const name = HtmlLocator.role("textbox", { name: "Section name" })
      s.click(HtmlLocator.role("button", { name: "Add section" }))
        .expectExact(HtmlCommand.Focus)
        .resolve(HtmlCommand.Focus, { found: true })
      s.type(name, "Work")
      s.keydown(name, "Escape")
      s.expect(name).toBeAbsent()
      s.expect(dialog).toExist()
      s.click(HtmlLocator.role("button", { name: "Add section" }))
        .expectExact(HtmlCommand.Focus)
        .resolve(HtmlCommand.Focus, { found: true })
      s.expect(HtmlLocator.role("button", { name: "Save Section" })).toBeDisabled()
      s.type(name, "Work")
      s.submit(HtmlLocator.role("form", { name: "Add section" })).expectExact(C.CreateSection)
      s.resolve(
        C.CreateSection,
        Message.SavedSection({ section: { id: "s2", groupId: "g1", name: "Work", position: 2 } as never }),
      )
      s.expect(name).toBeAbsent()
      s.expect(HtmlLocator.role("region", { name: "Work" })).toHaveText(/Work · 0/)
    }),
  )

  it.effect("an admin edits a room's name and topic in place; a bad name can't be saved", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, roomsTab({ role: "admin" }))
      s.click(options("general")).click(HtmlLocator.role("menuitem", { name: "Edit room" }))
      s.expectExact(HtmlCommand.Select).resolve(HtmlCommand.Select, { found: true })
      const name = HtmlLocator.role("textbox", { name: "Room name" })
      s.expect(name).toHaveValue("general")
      s.expect(HtmlLocator.role("button", { name: "Save room" })).toBeDisabled()
      s.type(name, "")
      s.expect(HtmlLocator.role("button", { name: "Save room" })).toBeDisabled()
      s.type(name, "قاعة  Town Hall ")
      s.expect(name).toHaveValue("قاعة Town Hall ")
      s.type(HtmlLocator.role("textbox", { name: "Topic" }), "Weekly news")
      s.submit(HtmlLocator.role("form", { name: "Edit room" })).expectExact(
        C.UpdateRoom.make({ roomId: "r1", name: "قاعة Town Hall", topic: "Weekly news" }),
      )
      s.resolve(C.UpdateRoom, Message.SavedRoom({ room: room(1, "قاعة Town Hall", null, 1, "Weekly news") }))
      s.expect(name).toBeAbsent()
      s.expect(HtmlLocator.role("link", { name: "#قاعة Town Hall" })).toHaveText(/Weekly news/)
    }),
  )

  it.effect("Escape closes a room menu without closing the dialog", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, roomsTab({ role: "owner" }))
      s.click(options("plans"))
      s.keydown(HtmlLocator.role("menuitem", { name: "Edit room" }), "Escape")
      s.expect(HtmlLocator.role("menuitem", { name: "Edit room" })).toBeAbsent()
      s.expect(dialog).toExist()
    }),
  )

  it.effect("an owner moves a room into a Section and up past its neighbour", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, roomsTab({ role: "owner" }))
      s.click(options("general"))
      s.expect(HtmlLocator.role("menuitem", { name: "Move up" })).toBeAbsent()
      s.expect(HtmlLocator.role("menuitem", { name: "No Section" })).toBeAbsent()
      s.click(HtmlLocator.role("menuitem", { name: "Plans" })).expectExact(C.MoveRoom)
      s.resolve(C.MoveRoom, Message.SavedRoom({ room: room(1, "general", "s1", 0) }))
      const plans = HtmlLocator.role("region", { name: "Plans" })
      s.expect(plans).toHaveText(/Plans · 1/)
      s.expect(Locator.inside(plans, HtmlLocator.role("link", { name: "#general" }))).toExist()
      s.click(options("plans"))
      s.expect(HtmlLocator.role("menuitem", { name: "Move up" })).toBeAbsent()
      s.click(HtmlLocator.role("menuitem", { name: "Plans" })).expectExact(C.MoveRoom)
      s.resolve(C.MoveRoom, Message.SavedRoom({ room: room(2, "plans", "s1", 1) }))
      s.click(options("plans"))
        .click(HtmlLocator.role("menuitem", { name: "Move up" }))
        .expectExact(C.MoveRoom)
      s.resolve(C.MoveRoom, Message.SavedRoom({ room: room(2, "plans", "s1", -1) }))
      s.expect(Locator.inside(plans, HtmlLocator.role("link"))).toHaveCount(2)
      s.click(options("general"))
      s.expect(HtmlLocator.role("menuitem", { name: "Move up" })).toExist()
      s.expect(HtmlLocator.role("menuitem", { name: "Move down" })).toBeAbsent()
      s.expect(HtmlLocator.role("menuitem", { name: "No Section" })).toExist()
    }),
  )
})

describe("rooms and sections in Group settings", () => {
  const team = [{ id: "s1", groupId: "g1", name: "Team", position: 1 }]
  const editRoom = (name: string) => HtmlLocator.role("button", { name: `Edit #${name}` })
  // Rooms tab › a room's … › Room settings.
  const openRoomSettings = (s: { click: (l: never) => unknown }, name: string) => {
    s.click(tab("Rooms") as never)
    s.click(HtmlLocator.role("button", { name: `Options for #${name}` }) as never)
    s.click(HtmlLocator.role("menuitem", { name: "Room settings" }) as never)
  }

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
      openRoomSettings(s as never, "general")
      const sheet = HtmlLocator.role("dialog", { name: "#general" })
      s.expect(sheet).toExist()
      s.click(HtmlLocator.role("button", { name: "🚀" }))
      s.expect(HtmlLocator.role("button", { name: "🚀" })).toHaveAttribute("aria-pressed", "true")
      s.change(HtmlLocator.role("combobox", { name: "Section" }), { value: "s1" })
      s.click(HtmlLocator.role("button", { name: "Save" }))
        .expectExact(C.SaveRoom)
        .resolve(C.SaveRoom, Message.SavedGroupLayout({ groupId: "g1", busy: "save-room" }))
        .expectExact(C.LoadMembers)
        .resolve(
          C.LoadMembers,
          Message.LoadedMembers({ groupId: "g1", members: { people: [mama, ali], bots: [], guests: [], former: [] } }),
        )
      s.expect(dialog).toExist()
    }),
  )

  it.effect("Back from a room's settings returns to Group settings", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ rooms: 2 }))
      openRoomSettings(s as never, "plans")
      s.click(HtmlLocator.role("button", { name: "Back" }))
        .expectExact(C.LoadMembers, C.LoadRoles)
        .resolve(C.LoadRoles, Message.LoadedRoles({ groupId: "g1", roles: [] }))
        .resolve(C.LoadMembers, Message.Ignored())
      s.expect(dialog).toExist()
    }),
  )

  it.effect("an admin opens a Section's dialog from its header, then deletes it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ sections: team }))
      s.click(tab("Rooms"))
      s.expect(HtmlLocator.role("region", { name: "Team" })).toExist()
      s.click(HtmlLocator.role("button", { name: "Edit section Team" }))
      s.expect(HtmlLocator.role("textbox", { name: "Section name" })).toHaveValue("Team")
      s.click(HtmlLocator.role("button", { name: "Delete section" }))
        .expectExact(C.DeleteSection)
        .resolve(C.DeleteSection, Message.Ignored())
    }),
  )

  it.effect("an admin deletes a room from its settings, after a confirm", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ rooms: 2 }))
      openRoomSettings(s as never, "plans")
      s.click(HtmlLocator.role("button", { name: "Delete room" }))
      const confirm = HtmlLocator.role("dialog", { name: "Delete room" })
      s.expect(confirm).toHaveText(/#plans and every message in it/)
      s.click(Locator.inside(confirm, HtmlLocator.role("button", { name: "Delete room" })))
        .expectExact(C.DeleteRoom)
        .resolve(C.DeleteRoom, Message.DeletedRoom({ groupId: "g1", roomId: "r2" }))
      s.expect(confirm).toBeAbsent()
    }),
  )

  it.effect("the last room has no Delete", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ rooms: 1 }))
      openRoomSettings(s as never, "general")
      s.expect(HtmlLocator.role("button", { name: "Delete room" })).toBeAbsent()
    }),
  )

  it.effect("a member sees the rooms as links, with no editing", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, settings({ role: "member", rooms: 2, sections: team }))
      s.click(tab("Rooms"))
      s.expect(Locator.inside(dialog, HtmlLocator.role("link", { name: "#general" }))).toExist()
      s.expect(editRoom("general")).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Add section" })).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Edit section Team" })).toBeAbsent()
    }),
  )
})

describe("Group settings Roles, Bans and Members (permissions §A)", () => {
  const role = (id: string, name: string, position: number, permissions: ReadonlyArray<string> = []) => ({
    id,
    groupId: "g1",
    name,
    color: id === "ro_mods" ? "violet" : null,
    position,
    permissions,
    mentionable: false,
    hoist: false,
    everyone: position === 0,
  })
  const roles = [
    role("ro_every", "@everyone", 0, ["ViewRoom"]),
    role("ro_admin", "Admin", 2, ["Administrator"]),
    role("ro_mods", "Mods", 1),
  ]
  const withRoles = (m: Model, mine: ReadonlyArray<string> = []): Model => ({
    ...m,
    store: {
      ...m.store,
      roles: { g1: roles as never },
      groups: {
        g1: {
          ...m.store.groups["g1"]!,
          members: [
            { groupId: "g1", memberId: "p_mama", role: "owner", joinedAt: 0, roleIds: [] },
            { groupId: "g1", memberId: "p_ali", role: "admin", joinedAt: 0, roleIds: mine },
          ] as never,
          me: { groupId: "g1", memberId: "p_ali", role: "admin", joinedAt: 0, roleIds: mine } as never,
        },
      },
    },
  })

  it.effect(
    "Roles lists roles highest first with @everyone last; a role opens its page with flags in three groups",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(App, { ...props, route })
        const m = settings({ ui: {} })
        ackComposers(
          s,
          withRoles({ ...m, ui: { ...m.ui, sheet: { ...(m.ui.sheet as object), tab: "roles" } as never } }, [
            "ro_admin",
          ]),
        )
        s.expect(HtmlLocator.role("button", { name: "New role" })).toExist()
        // Admin is my own top role: locked, not draggable. Mods is below it: draggable.
        s.expect(HtmlLocator.role("button", { name: "Move Admin" })).toBeAbsent()
        s.expect(HtmlLocator.role("button", { name: "Move Mods" })).toExist()
        s.click(HtmlLocator.role("button", { name: /^Mods/ }))
        s.expect(HtmlLocator.role("textbox", { name: "Role name" })).toHaveValue("Mods")
        s.expect(HtmlLocator.role("radio", { name: "Violet" })).toHaveAttribute("aria-checked", "true")
        s.expect(HtmlLocator.role("switch", { name: "Show separately" })).toExist()
        s.expect(HtmlLocator.role("switch", { name: "Ban members" })).toExist()
        s.expect(HtmlLocator.role("switch", { name: "Use Bots" })).toExist()
        s.click(HtmlLocator.role("switch", { name: "Send messages" }))
          .expectExact(C.UpdateRole)
          .resolve(
            C.UpdateRole,
            Message.UpsertedRole({ role: { ...roles[2], permissions: ["SendMessages"] } as never, open: false }),
          )
      }),
  )

  it.effect("a plain member sees roles read-only and no Bans tab", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = settings({ role: "member" })
      ackComposers(s, { ...m, ui: { ...m.ui, sheet: { ...(m.ui.sheet as object), tab: "roles" } as never } })
      s.expect(tab("Bans")).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "New role" })).toBeAbsent()
    }),
  )

  it.effect("a member's … menu gives a role; the owner has no Remove or Ban", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      // Mama is the Group's owner here; as owner-less admin with the Admin role I can still give Mods to myself.
      ackComposers(s, withRoles(settings(), ["ro_admin"]))
      s.click(HtmlLocator.role("button", { name: "Options for Ali" }))
      s.click(HtmlLocator.role("menuitem", { name: "Mods" }))
        .expectExact(C.GiveRole)
        .resolve(
          C.GiveRole,
          Message.UpdatedMember({
            member: {
              groupId: "g1",
              memberId: "p_ali",
              role: "admin",
              joinedAt: 0,
              roleIds: ["ro_admin", "ro_mods"],
            } as never,
          }),
        )
      // The owner can't be removed or banned; a role below mine I may still give them.
      s.click(HtmlLocator.role("button", { name: "Options for Mama" }))
      s.expect(HtmlLocator.role("menuitem", { name: "Ban" })).toBeAbsent()
      s.expect(HtmlLocator.role("menuitem", { name: "Remove from Group" })).toBeAbsent()
    }),
  )

  it.effect("without Send messages the room's composer says so", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = family({ role: "member" })
      const g = m.store.groups["g1"]!
      ackComposers(s, {
        ...m,
        store: {
          ...m.store,
          groups: { g1: { ...g, rooms: g.rooms.map((r) => ({ ...r, myPermissions: ["ViewRoom"] })) } },
        },
      })
      s.expect(HtmlLocator.role("status")).toHaveText(/You can't send messages in this room/)
    }),
  )
})
