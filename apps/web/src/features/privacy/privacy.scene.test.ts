import type { Person, PersonWithStatus, PrivacySettings } from "@nawah/contracts"
import { DEFAULT_PRIVACY } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute, type SettingsPage } from "../../app/route.ts"

const who = (id: string, displayName: string, contact: string | null = null): PersonWithStatus => ({
  person: {
    id: id as never,
    handle: id.slice(2) as never,
    displayName,
    avatarColor: "#0f766e",
    photoUpdatedAt: null,
    createdAt: 0,
    contact: contact === null ? null : { name: contact },
  } as Person,
  status: { presence: "offline", dnd: false, custom: null, lastSeen: { approx: "week" } } as never,
})
const ali = who("p_ali", "Ali")
const sara = who("p_sara", "Sara Haddad", "Sis")
const omar = who("p_omar", "Omar")

const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const
const page = (p: SettingsPage) => AppRoute.SettingsPage({ params: { page: p } })

const signedIn = (route: Model["route"], store: Partial<Model["store"]> = {}): Model => {
  const m = initialModel({ ...props, route })
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: { ...m.store, me: ali, contacts: [sara], ...store },
    ui: { ...m.ui, sessions: [] },
  }
}
const scene = (route: Model["route"], store: Partial<Model["store"]> = {}) =>
  HtmlScene.make(App, { ...props, route }).pipe(
    Effect.map((s) => {
      s.given(signedIn(route, store))
      return s
    }),
  )

const link = (name: string | RegExp) => HtmlLocator.role("link", { name })
const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const region = (name: string) => HtmlLocator.role("region", { name })
const dialog = (name: string | RegExp) => HtmlLocator.role("dialog", { name })
const radio = (name: string) => HtmlLocator.role("radio", { name })

describe("Privacy and Security", () => {
  it.effect("lists the six rules with their summary, Read receipts and Blocked people above Security", () =>
    Effect.gen(function* () {
      const privacy: PrivacySettings = {
        ...DEFAULT_PRIVACY,
        lastSeen: { base: "contacts", allow: ["p_omar" as never], deny: ["p_sara" as never] },
      }
      const s = yield* scene(page("security"), { privacy, blocked: [omar] })
      s.expect(region("Privacy and Security")).toExist()
      s.expect(link(/Last seen & online/)).toHaveText(/My contacts \(−1, \+1\)/)
      for (const name of ["Profile photo", "Messages", "Groups", "Find me by handle", "Forwarded messages"])
        s.expect(link(new RegExp(name))).toHaveText(/Everybody/)
      s.expect(link(/Blocked people/)).toHaveText(/1/)
      s.expect(HtmlLocator.role("switch", { name: "Read receipts" })).toHaveAttribute("aria-checked", "true")
      s.click(HtmlLocator.role("switch", { name: "Read receipts" })).expectExact(C.SetReadReceipts.make({ on: false }))
      s.resolve(C.SetReadReceipts, Message.SavedPrivacy({ settings: { ...privacy, readReceipts: false } }))
      s.expect(HtmlLocator.role("switch", { name: "Read receipts" })).toHaveAttribute("aria-checked", "false")
      s.expect(button("Change password")).toExist()
    }),
  )

  it.effect("a rule page: picking a base saves it and shows the exception lists that base keeps", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("privacy-messages"))
      s.expect(radio("Everybody")).toHaveAttribute("aria-checked", "true")
      s.expect(region("Never allow")).toExist()
      s.expect(region("Always allow")).toBeAbsent()
      s.click(radio("Nobody")).expectExact(
        C.SetPrivacy.make({ key: "messages", rule: { base: "nobody", allow: [], deny: [] } }),
      )
      s.resolve(
        C.SetPrivacy,
        Message.SavedPrivacy({ settings: { ...DEFAULT_PRIVACY, messages: { base: "nobody", allow: [], deny: [] } } }),
      )
      s.expect(region("Never allow")).toBeAbsent()
      s.expect(region("Always allow")).toExist()
      s.expect(link("Privacy and Security")).toExist()
    }),
  )

  it.effect("Add people opens the picker with my Contacts first; Add saves them into the list", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("privacy-photo"))
      s.click(Locator.inside(region("Never allow"), button("Add people")))
      s.expect(dialog("Never allow")).toExist()
      s.click(HtmlLocator.role("checkbox", { name: /Sis/ }))
      s.click(button("Add 1")).expectExact(
        C.SetPrivacy.make({ key: "photo", rule: { base: "everybody", allow: [], deny: ["p_sara" as never] } }),
      )
      const denied = { base: "everybody", allow: [], deny: ["p_sara" as never] } as const
      s.resolve(C.SetPrivacy, Message.SavedPrivacy({ settings: { ...DEFAULT_PRIVACY, photo: denied } }))
      s.expect(dialog("Never allow")).toBeAbsent()
      s.expect(Locator.inside(region("Never allow"), button("Sis"))).toExist()
      s.click(button("Remove Sis")).expectExact(
        C.SetPrivacy.make({ key: "photo", rule: { base: "everybody", allow: [], deny: [] } }),
      )
      s.resolve(C.SetPrivacy, Message.SavedPrivacy({ settings: DEFAULT_PRIVACY }))
      s.expect(Locator.inside(region("Never allow"), button("Sis"))).toBeAbsent()
    }),
  )
})

describe("Contacts and blocking", () => {
  it.effect("Contacts lists my name for them with last seen; search narrows; rename saves my name", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("contacts"), { contacts: [sara, who("p_zed", "Zed", "Zed")] })
      s.expect(button("Sis")).toHaveText(/last seen within a week/)
      s.type(HtmlLocator.role("searchbox", { name: "Search contacts" }), "haddad")
      s.expect(button("Zed")).toBeAbsent()
      s.click(button("Rename Sis"))
      s.expect(dialog("Edit contact")).toExist()
      s.type(HtmlLocator.role("textbox", { name: /Name/ }), "Sister")
      s.click(button("Save")).expectExact(C.SaveContact.make({ personId: "p_sara", name: "Sister", adding: false }))
      const renamed = { ...sara, person: { ...sara.person, contact: { name: "Sister" } } }
      s.resolve(C.SaveContact, Message.SavedContact({ people: [renamed], added: false }))
      s.expect(button("Sister")).toExist()
    }),
  )

  it.effect("Unblock asks first, then removes them from Blocked people", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("blocked"), { blocked: [omar] })
      s.click(button("Unblock Omar"))
      s.expect(dialog("Unblock Omar?")).toExist()
      s.click(Locator.inside(dialog("Unblock Omar?"), button("Unblock"))).expectExact(
        C.Unblock.make({ personId: "p_omar", name: "Omar" }),
      )
      s.resolve(C.Unblock, Message.Unblocked({ personId: "p_omar", name: "Omar" })).expectExact(C.ExpireToast)
      s.expect(button("Omar")).toBeAbsent()
      s.expect(Locator.inside(region("Blocked people"), HtmlLocator.role("status"))).toHaveText(
        "You haven't blocked anyone",
      )
      s.resolve(C.ExpireToast, Message.ClearedToast({ id: 1 }))
    }),
  )
})
