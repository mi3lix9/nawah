import type { Person, PersonWithStatus, Status } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator, Story } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute, settingsHref } from "../../app/route.ts"

const person: Person = {
  id: "p_ali" as never,
  handle: "ali" as never,
  displayName: "Ali",
  avatarColor: "#0f766e",
  photoUpdatedAt: null,
  createdAt: 0,
  contact: null,
}
const status = (s: Partial<Status> = {}): Status => ({
  personId: person.id,
  presence: "online",
  dnd: false,
  custom: null,
  lastSeen: null,
  ...s,
})
const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const

const signedIn = (route: Model["route"], me: PersonWithStatus): Model => {
  const m = initialModel({ ...props, route })
  return { ...m, boot: "signed-in", connection: "online", store: { ...m.store, me } }
}
const scene = (route: Model["route"] = AppRoute.Home(), st: Status = status()) =>
  HtmlScene.make(App, { ...props, route }).pipe(
    Effect.map((s) => {
      s.given(signedIn(route, { person, status: st }))
      return s
    }),
  )

const trigger = HtmlLocator.role("button", { name: /^Ali/ })
const menu = HtmlLocator.role("menu", { name: "Account menu" })
const item = (name: string | RegExp) => Locator.inside(menu, HtmlLocator.role("menuitem", { name }))
const dialog = HtmlLocator.role("dialog", { name: "Set a status" })
/** Opens the menu; the first item takes focus. */
const openMenu = (s: HtmlScene.Steps<typeof App>) =>
  s
    .click(trigger)
    .expectExact(C.FocusMenuItem.make({ step: 0 }))
    .resolve(C.FocusMenuItem, Message.Ignored())
const inDialog = (role: "button" | "switch" | "radio" | "textbox", name: string | RegExp) =>
  Locator.inside(dialog, HtmlLocator.role(role, { name }))

describe("Account menu (bottom of the chat list)", () => {
  it.effect("shows me and my status; opens upward with Profile, Settings and Sign out; closes on a second click", () =>
    Effect.gen(function* () {
      const s = yield* scene(AppRoute.Home(), status({ custom: { emoji: "🌴", text: "Vacationing" } }))
      s.expect(trigger).toHaveText(/🌴 Vacationing/)
      s.expect(trigger).toHaveAttribute("aria-expanded", "false")
      s.expect(menu).toBeAbsent()
      openMenu(s)
      s.expect(trigger).toHaveAttribute("aria-expanded", "true")
      s.expect(menu).toHaveText(/@ali/)
      s.expect(item("Profile")).toHaveAttribute("href", settingsHref("profile"))
      s.expect(item("Settings")).toHaveAttribute("href", AppRoute.Settings.href())
      s.expect(item("Sign out")).toExist()
      s.expect(Locator.inside(menu, HtmlLocator.role("menuitemradio", { name: /Automatic/ }))).toHaveAttribute(
        "aria-checked",
        "true",
      )
      s.click(trigger)
      s.expect(menu).toBeAbsent()
    }),
  )

  it.effect("arrows move focus, Escape closes; Do not disturb applies at once; Sign out signs out", () =>
    Effect.gen(function* () {
      const s = yield* scene()
      openMenu(s)
      s.keydown(menu, "ArrowDown").expectExact(C.FocusMenuItem.make({ step: 1 }))
      s.resolve(C.FocusMenuItem, Message.Ignored())
      s.fireDocument("keydown", { key: "Escape" })
      s.expect(menu).toBeAbsent()
      openMenu(s)
      s.click(Locator.inside(menu, HtmlLocator.role("menuitemradio", { name: /^Do not disturb/ })))
        .expectExact(C.SetStatus.make({ emoji: "", text: "", clearAfter: "never", dnd: true, clear: true }))
        .resolve(C.SetStatus, Message.SavedStatus({ status: status() }))
      s.expectExact(C.ExpireToast).resolve(C.ExpireToast, Message.ClearedToast({ id: 0 }))
      s.expect(menu).toBeAbsent()
      openMenu(s)
      s.click(item("Sign out")).expectExact(C.SignOut).resolve(C.SignOut, Message.SignedOut())
    }),
  )

  it("a route change closes the menu", () => {
    const s = Story.start(App, { ...props, route: AppRoute.Home() }).given({
      ...signedIn(AppRoute.Home(), { person, status: status() }),
    })
    s.send(Message.ToggledAccountMenu()).expectExact(C.FocusMenuItem).resolve(C.FocusMenuItem, Message.Ignored())
    assert.isTrue(s.model.ui.accountMenu)
    s.send(Message.ChangedRoute({ route: AppRoute.Settings() }))
    assert.isFalse(s.model.ui.accountMenu)
  })

  it.effect("the × beside my status clears it", () =>
    Effect.gen(function* () {
      const s = yield* scene(AppRoute.Home(), status({ custom: { emoji: "🤒", text: "Out sick" } }))
      openMenu(s)
      s.click(item("Clear status"))
        .expectExact(C.SetStatus.make({ emoji: "", text: "", clearAfter: "never", dnd: false, clear: true }))
        .resolve(C.SetStatus, Message.SavedStatus({ status: status() }))
      s.expectExact(C.ExpireToast).resolve(C.ExpireToast, Message.ClearedToast({ id: 0 }))
      s.expect(menu).toBeAbsent()
    }),
  )
})

describe("Set a status", () => {
  it.effect("a suggestion fills the field, its duration and DND; Save sends them and closes the dialog", () =>
    Effect.gen(function* () {
      const s = yield* scene()
      openMenu(s)
      s.click(item("Set a status"))
      s.expect(dialog).toExist()
      s.expect(inDialog("button", /Save/)).toBeDisabled()
      s.click(inDialog("button", /Focusing/))
      s.expect(inDialog("textbox", "Status text")).toHaveValue("Focusing")
      s.expect(inDialog("radio", "1 hour")).toHaveAttribute("aria-checked", "true")
      s.expect(inDialog("switch", /Do not disturb/)).toHaveAttribute("aria-checked", "true")
      s.click(inDialog("radio", "30 minutes"))
      s.click(inDialog("button", /Save/)).expectExact(
        C.SetStatus.make({ emoji: "🎧", text: "Focusing", clearAfter: "30m", dnd: true, clear: false }),
      )
      s.resolve(
        C.SetStatus,
        Message.SavedStatus({ status: status({ dnd: true, custom: { emoji: "🎧", text: "Focusing" } }) }),
      )
      s.expectExact(C.ExpireToast).resolve(C.ExpireToast, Message.ClearedToast({ id: 0 }))
      s.expect(dialog).toBeAbsent()
      s.expect(trigger).toHaveText(/🎧 Focusing/)
    }),
  )

  it.effect("opens with my current status; Cancel sends nothing; Clear status clears it", () =>
    Effect.gen(function* () {
      const s = yield* scene(AppRoute.Home(), status({ custom: { emoji: "🏡", text: "Working remotely" } }))
      openMenu(s)
      s.click(item(/Working remotely/))
      s.expect(inDialog("textbox", "Status text")).toHaveValue("Working remotely")
      // Nothing changed yet: Save waits.
      s.expect(inDialog("button", /Save/)).toBeDisabled()
      s.click(inDialog("button", "Cancel")).expectNone()
      s.expect(dialog).toBeAbsent()
      openMenu(s)
      s.click(item(/Working remotely/))
      s.click(inDialog("button", "Clear status"))
        .expectExact(C.SetStatus.make({ emoji: "", text: "", clearAfter: "never", dnd: false, clear: true }))
        .resolve(C.SetStatus, Message.SavedStatus({ status: status() }))
      s.expectExact(C.ExpireToast).resolve(C.ExpireToast, Message.ClearedToast({ id: 0 }))
      s.expect(dialog).toBeAbsent()
    }),
  )

  it.effect("the DND switch only changes the draft until Save", () =>
    Effect.gen(function* () {
      const s = yield* scene()
      openMenu(s)
      s.click(item("Set a status"))
      s.click(inDialog("switch", /Do not disturb/)).expectNone()
      s.click(inDialog("button", /Save/))
        .expectExact(C.SetStatus.make({ emoji: "", text: "", clearAfter: "never", dnd: true, clear: false }))
        .resolve(C.SetStatus, Message.SavedStatus({ status: status() }))
      s.expectExact(C.ExpireToast).resolve(C.ExpireToast, Message.ClearedToast({ id: 0 }))
    }),
  )

  it("#/settings/status (the old page) opens Set a status, filled with my status", () => {
    const route = AppRoute.SettingsPage({ params: { page: "status" } })
    const s = Story.start(App, { ...props, route: AppRoute.Home() }).given(
      signedIn(AppRoute.Home(), { person, status: status({ custom: { emoji: "🚌", text: "Commuting" } }) }),
    )
    s.send(Message.ChangedRoute({ route })).expectExact(C.LoadMePage).keepPending(C.LoadMePage)
    assert.strictEqual(s.model.ui.sheet?._tag, "Status")
    assert.deepStrictEqual(s.model.ui.status, { emoji: "🚌", text: "Commuting", clearAfter: "never", dnd: false })
  })

  it.effect("…and Settings has no Status page or link any more: Profile shows under the dialog", () =>
    Effect.gen(function* () {
      const s = yield* scene(AppRoute.SettingsPage({ params: { page: "status" } }))
      const nav = HtmlLocator.role("navigation", { name: "Settings" })
      s.expect(Locator.inside(nav, HtmlLocator.role("link", { name: "Status" }))).toBeAbsent()
      s.expect(HtmlLocator.role("region", { name: "Status" })).toBeAbsent()
      s.expect(HtmlLocator.role("region", { name: "Profile" })).toExist()
    }),
  )
})
