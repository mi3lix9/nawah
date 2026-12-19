import type { Person, PersonWithStatus, SessionInfo } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { FakeDb } from "@nawah/client/fake"
import { customTheme, DEFAULT_THEME, encodeTheme, PRESETS, WALLPAPERS } from "@nawah/ui/theme"
import { Effect } from "effect"
import { Locator, Story } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute, type SettingsPage, settingsHref } from "../../app/route.ts"
import { applyLocale } from "../../platform/locale.ts"

const T0 = 1_760_000_000_000
const person: Person = {
  id: "p_ali" as never,
  handle: "ali" as never,
  displayName: "Ali",
  avatarColor: "#0f766e",
  photoUpdatedAt: null,
  createdAt: 0,
  contact: null,
}
const ali: PersonWithStatus = { person, status: { presence: "online", dnd: false, custom: null } as never }
const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const
const page = (p: SettingsPage) => AppRoute.SettingsPage({ params: { page: p } })

const signedIn = (route: Model["route"], ui: Partial<Model["ui"]> = {}): Model => {
  const m = initialModel({ ...props, route })
  return { ...m, boot: "signed-in", connection: "online", store: { ...m.store, me: ali }, ui: { ...m.ui, ...ui } }
}
const scene = (route: Model["route"], ui: Partial<Model["ui"]> = {}) =>
  HtmlScene.make(App, { ...props, route }).pipe(
    Effect.map((s) => {
      s.given(signedIn(route, ui))
      return s
    }),
  )

const nav = HtmlLocator.role("navigation", { name: "Settings" })
const link = (name: string | RegExp) => HtmlLocator.role("link", { name })
const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const region = (name: string) => HtmlLocator.role("region", { name })
const alert = HtmlLocator.role("alert")

describe("Settings: sections and pages", () => {
  it.effect("desktop /settings: the profile card, every section's link, and the Profile page beside them", () =>
    Effect.gen(function* () {
      const s = yield* scene(AppRoute.Settings())
      s.expect(nav).toExist()
      s.expect(link("Profile: Ali")).toHaveText(/@ali/)
      for (const [p, title] of [
        ["chat", "Chat"],
        ["computers", "My computers"],
        ["bots", "My Bots"],
        ["contacts", "Contacts"],
        ["security", "Privacy and Security"],
      ] as const)
        s.expect(Locator.inside(nav, link(title))).toHaveAttribute("href", settingsHref(p))
      // The account card is the one way to Profile: no second "Profile" row.
      s.expect(Locator.inside(nav, link("Profile: Ali"))).toHaveAttribute("href", settingsHref("profile"))
      s.expect(Locator.inside(nav, link("Profile: Ali"))).toHaveAttribute("aria-current", "page")
      s.expect(Locator.inside(nav, link("Profile"))).toBeAbsent()
      s.expect(region("Profile")).toExist()
      s.expect(HtmlLocator.role("textbox", { name: "Display name" })).toHaveValue("Ali")
    }),
  )

  it.effect("phone: /settings is the list alone; a page hides the list and has Back to Settings", () =>
    Effect.gen(function* () {
      // The list is the sidebar card's second column ("rooms"); a page is the main pane. The phone shows one.
      const s = yield* scene(AppRoute.Settings())
      const shows = Locator.attr("data-show")
      s.expect(shows).toHaveAttribute("data-show", "rooms")
      s.expect(Locator.inside(Locator.attr("data-pane", "rooms"), nav)).toExist()
      s.given(signedIn(page("security")))
      s.expect(shows).toHaveAttribute("data-show", "main")
      s.expect(Locator.inside(Locator.attr("data-pane", "main"), region("Privacy and Security"))).toExist()
      s.expect(link("Back to Settings")).toHaveAttribute("href", AppRoute.Settings.href())
      s.expect(Locator.inside(nav, link("Privacy and Security"))).toHaveAttribute("aria-current", "page")
    }),
  )

  it.effect("/me still reaches Settings", () =>
    Effect.gen(function* () {
      const s = yield* scene(AppRoute.Me())
      s.expect(nav).toExist()
      s.expect(region("Profile")).toExist()
    }),
  )

  it("loads the computers and Bots on every Settings route, and the sessions on Security", () => {
    const go = (route: Model["route"]) =>
      Story.start(App, { ...props, route })
        .given(signedIn(AppRoute.Home()))
        .send(Message.ChangedRoute({ route }))
    go(AppRoute.Me()).expectExact(C.LoadMePage)
    go(page("chat")).expectExact(C.LoadMePage)
    go(page("security")).expectExact(C.LoadMePage, C.LoadSessions, C.LoadPrivacy)
    go(page("contacts")).expectExact(C.LoadMePage, C.LoadContacts)
    go(page("blocked")).expectExact(C.LoadMePage, C.LoadBlocked)
  })
})

describe("Settings › Profile", () => {
  const save = button("Save")
  const handleBox = HtmlLocator.role("textbox", { name: "Handle" })

  it.effect("a new name saves and shows in the profile card", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("profile"))
      s.expect(save).toBeDisabled()
      s.type(HtmlLocator.role("textbox", { name: "Display name" }), "Ali B.")
      s.click(save).expectExact(C.UpdateProfile.make({ displayName: "Ali B." }))
      s.resolve(C.UpdateProfile, Message.SavedProfile({ person: { ...person, displayName: "Ali B." } }))
      s.expect(link("Profile: Ali B.")).toExist()
      s.expect(HtmlLocator.role("textbox", { name: "Display name" })).toHaveValue("Ali B.")
      s.expect(save).toBeDisabled()
    }),
  )

  it.effect("a new @handle is lowercased as typed, saves, and shows everywhere", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("profile"))
      s.expect(handleBox).toHaveValue("ali")
      s.type(handleBox, "Ali_B")
      s.expect(handleBox).toHaveValue("ali_b")
      s.click(save).expectExact(C.UpdateProfile.make({ displayName: "Ali", handle: "ali_b" }))
      s.resolve(C.UpdateProfile, Message.SavedProfile({ person: { ...person, handle: "ali_b" as never } }))
      s.expect(link("Profile: Ali")).toHaveText(/@ali_b/)
      s.expect(handleBox).toHaveValue("ali_b")
      s.expect(save).toBeDisabled()
    }),
  )

  it.effect("a too-short handle is flagged and can't be saved", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("profile"))
      s.type(handleBox, "al")
      s.expect(handleBox).toHaveAttribute("aria-invalid", "true")
      s.expect(alert).toHaveText("3 to 30 characters: a–z, 0–9 and _.")
      s.expect(save).toBeDisabled()
    }),
  )

  it.effect("a handle that's taken shows the answer under the field; editing clears it", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("profile"))
      s.type(handleBox, "atlas")
      s.click(save).expectExact(C.UpdateProfile.make({ displayName: "Ali", handle: "atlas" }))
      s.expect(button("Saving…")).toBeDisabled()
      s.resolve(C.UpdateProfile, Message.FailedProfileHandle({ reason: "That handle is taken. Try another." }))
      s.expect(alert).toHaveText("That handle is taken. Try another.")
      s.expect(handleBox).toHaveAttribute("aria-invalid", "true")
      s.expect(link("Profile: Ali")).toHaveText(/@ali\b/)
      s.type(handleBox, "atlas_2")
      s.expect(alert).toBeAbsent()
      s.expect(save).toBeDisabled(false)
    }),
  )
})

describe("a person's name and photo change everywhere (PersonChanged)", () => {
  it("the home list shows the new name and loads the new photo", () => {
    const db = new FakeDb(() => T0)
    const home = db.homeRows()
    const chat = home.find((r) => r.type === "conversation" && r.conversation.kind === "chat")
    assert.ok(chat?.type === "conversation")
    const other = chat.members.people[0]!.person
    const base = signedIn(AppRoute.Home())
    const s = Story.start(App, { ...props, route: AppRoute.Home() }).given({
      ...base,
      store: { ...base.store, home },
    })
    s.send(
      Message.ReceivedEvent({
        event: { _tag: "PersonChanged", person: { ...other, displayName: "Renamed", photoUpdatedAt: T0 as never } },
      }),
    )
    const row = s.model.store.home.find((r) => r.type === "conversation" && r.conversation.id === chat.conversation.id)
    assert.ok(row?.type === "conversation")
    assert.strictEqual(row.members.people[0]!.person.displayName, "Renamed")
    s.expectExact(C.LoadPhoto.make({ id: other.id, group: false, key: `${other.id}:${T0}` }))
  })
})

const session = (id: string, device: string | null, current = false): SessionInfo => ({
  id: id as never,
  device,
  createdAt: T0,
  expiresAt: T0 + 1,
  current,
})
const thisOne = session("ses_this", "This browser", true)

describe("Settings › Security", () => {
  const dialog = HtmlLocator.role("dialog", { name: "Change password" })
  const pw = (s: HtmlScene.Steps<typeof App>, current: string, next: string, confirm = next) =>
    s
      .type(HtmlLocator.label("Current password"), current)
      .type(HtmlLocator.label("New password"), next)
      .type(HtmlLocator.label("Confirm new password"), confirm)
      .click(Locator.inside(dialog, button("Change password")))

  it.effect("Change password is a button that opens a dialog; Cancel closes it and forgets what was typed", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("security"), { sessions: [thisOne] })
      s.expect(HtmlLocator.label("Current password")).toBeAbsent()
      s.click(button("Change password"))
      s.expect(dialog).toExist()
      s.type(HtmlLocator.label("Current password"), "secret")
      s.click(Locator.inside(dialog, button("Cancel")))
      s.expect(HtmlLocator.label("Current password")).toBeAbsent()
      s.click(button("Change password"))
      s.expect(HtmlLocator.label("Current password")).toHaveValue("")
    }),
  )

  it.effect(
    "the dialog checks the fields first: no current password, a short one, or a mismatch never reach the server",
    () =>
      Effect.gen(function* () {
        const s = yield* scene(page("security"), { sessions: [thisOne] })
        s.click(button("Change password"))
        s.click(Locator.inside(dialog, button("Change password"))).expectNone()
        s.expect(alert).toHaveText("Enter your current password.")
        pw(s, "password", "short").expectNone()
        s.expect(alert).toHaveText(/8/)
        s.expect(dialog).toExist()
      }),
  )

  it.effect("a wrong current password shows Wrong password; mismatched new ones never reach the server", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("security"), { sessions: [thisOne] })
      s.click(button("Change password"))
      pw(s, "password", "new password", "other password").expectNone()
      s.expect(alert).toHaveText("The new passwords don't match.")
      pw(s, "nope", "new password").expectExact(C.ChangePassword.make({ current: "nope", next: "new password" }))
      s.resolve(C.ChangePassword, Message.FailedPassword({ reason: "Wrong password" }))
      s.expect(alert).toHaveText("Wrong password")
      s.expect(dialog).toExist()
    }),
  )

  it.effect("a changed password closes the dialog, says the other sessions were signed out, and reloads them", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("security"), { sessions: [thisOne, session("ses_2", "Chrome on Linux")] })
      s.click(button("Change password"))
      pw(s, "password", "new password").expectExact(C.ChangePassword)
      s.resolve(C.ChangePassword, Message.ChangedPassword()).expectExact(C.ExpireToast, C.LoadSessions)
      s.expect(HtmlLocator.role("status")).toHaveText(/Your other sessions were signed out/)
      s.expect(dialog).toBeAbsent()
      s.resolve(C.LoadSessions, Message.LoadedSessions({ sessions: [thisOne] }))
      s.expect(HtmlLocator.role("listitem", { name: "Chrome on Linux" })).toBeAbsent()
      s.resolve(C.ExpireToast, Message.ClearedToast({ id: 1 }))
      s.click(button("Change password"))
      s.expect(HtmlLocator.label("Current password")).toHaveValue("")
    }),
  )

  it.effect("sessions: This device is tagged; Sign out on another removes it; a missing device reads Unknown", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("security"), {
        sessions: [thisOne, session("ses_2", "Chrome on Linux"), session("ses_3", null)],
      })
      s.expect(HtmlLocator.role("listitem", { name: "This browser" })).toHaveText(/This device/)
      s.expect(HtmlLocator.role("listitem", { name: "Unknown device" })).toExist()
      s.click(button("Sign out Chrome on Linux")).expectExact(C.RevokeSession.make({ sessionId: "ses_2" }))
      s.resolve(C.RevokeSession, Message.LoadedSessions({ sessions: [thisOne, session("ses_3", null)] }))
      s.expect(HtmlLocator.role("listitem", { name: "Chrome on Linux" })).toBeAbsent()
      s.click(button("Sign out all other sessions")).expectExact(C.RevokeOtherSessions)
      s.resolve(C.RevokeOtherSessions, Message.LoadedSessions({ sessions: [thisOne] }))
      s.expect(button("Sign out all other sessions")).toBeAbsent()
    }),
  )

  it.effect("signing out this device's session signs me out", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("security"), { sessions: [thisOne] })
      s.click(button("Sign out This browser")).expectExact(C.SignOut).resolve(C.SignOut, Message.SignedOut())
    }),
  )
})

describe("Settings › Language", () => {
  const radio = (name: string) =>
    Locator.inside(HtmlLocator.role("radiogroup", { name: "Language" }), HtmlLocator.role("radio", { name }))

  it.effect("a vertical list: System is chosen first; picking English checks it alone and saves it", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("language"))
      s.expect(radio("System")).toHaveAttribute("aria-checked", "true")
      s.expect(radio("System")).toHaveText(/Your device's language/)
      s.click(radio("English")).expectExact(C.ApplyLocale).resolve(C.ApplyLocale, Message.Ignored())
      s.expect(radio("English")).toHaveAttribute("aria-checked", "true")
      s.expect(radio("System")).toHaveAttribute("aria-checked", "false")
      s.expect(radio("العربية")).toHaveAttribute("aria-checked", "false")
    }),
  )
})

describe("Settings › Chat › Theme", () => {
  const sunset = PRESETS.find((p) => p.name === "Sunset")!
  const ocean = PRESETS.find((p) => p.name === "Ocean")!
  const radio = (name: string) => HtmlLocator.role("radio", { name: new RegExp(`^${name}$`) })
  const tiles = HtmlLocator.role("radiogroup", { name: "Wallpaper" })

  it.effect("the default is Classic; choosing a preset applies and saves it", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("chat"))
      s.expect(radio("Classic")).toHaveAttribute("aria-checked", "true")
      s.click(radio("Sunset")).expectExact(C.ApplyTheme.make({ mode: "system", theme: sunset }))
      s.resolve(C.ApplyTheme, Message.Ignored())
      s.expect(radio("Sunset")).toHaveAttribute("aria-checked", "true")
      s.expect(radio("Classic")).toHaveAttribute("aria-checked", "false")
    }),
  )

  it.effect("Paste theme JSON: bad JSON shows an error and changes nothing; good JSON applies", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("chat"))
      const box = HtmlLocator.role("textbox", { name: "Theme JSON" })
      s.click(button("Paste theme JSON"))
      s.type(box, "{ not a theme").click(button("Apply theme")).expectNone()
      s.expect(alert).toHaveText(/isn't theme JSON/)
      s.expect(radio("Classic")).toHaveAttribute("aria-checked", "true")
      s.type(box, encodeTheme(ocean)).click(button("Apply theme"))
      s.expectExact(C.ApplyTheme.make({ mode: "system", theme: ocean })).resolve(C.ApplyTheme, Message.Ignored())
      s.expect(radio("Ocean")).toHaveAttribute("aria-checked", "true")
      s.expect(box).toBeAbsent()
    }),
  )

  it.effect("a custom accent and bubble colors apply as a Custom theme", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("chat"))
      s.type(HtmlLocator.label("Accent color"), "#FF0000")
      // Classic's own night accent gives way to the picked one; its bubbles and night fill stay until edited.
      const fill = DEFAULT_THEME.dark!.fill!
      const red = {
        ...DEFAULT_THEME,
        name: "Custom",
        accent: "#ff0000",
        light: { bubble: ["#effdde"] },
        dark: { bubble: ["#2b5278"], fill },
      }
      assert.deepStrictEqual(customTheme(DEFAULT_THEME, { ...DEFAULT_THEME, accent: "#ff0000" }), red)
      s.expectExact(C.ApplyTheme.make({ mode: "system", theme: red })).resolve(C.ApplyTheme, Message.Ignored())
      s.expect(radio("Classic")).toHaveAttribute("aria-checked", "false")
      s.click(button("Add bubble color"))
      const { light: _, ...rest } = red
      const plain = { ...rest, dark: { fill } }
      s.expectExact(C.ApplyTheme.make({ mode: "system", theme: { ...plain, bubble: ["#ff0000"] } }))
      s.resolve(C.ApplyTheme, Message.Ignored())
      s.click(button("Remove bubble color 1"))
      s.expectExact(C.ApplyTheme.make({ mode: "system", theme: plain })).resolve(C.ApplyTheme, Message.Ignored())
    }),
  )

  it.effect("Wallpaper: a ready tile, a pattern and its strength apply as Custom; None leaves the plain page", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("chat"))
      const card = region("Wallpaper")
      const apply = (theme: typeof DEFAULT_THEME) =>
        s.expectExact(C.ApplyTheme.make({ mode: "system", theme })).resolve(C.ApplyTheme, Message.Ignored())
      // The default theme has a wallpaper: its tile is the chosen one, with chat doodles.
      s.expect(Locator.inside(card, radio("Classic wallpaper"))).toHaveAttribute("aria-checked", "true")
      s.expect(Locator.inside(card, radio("Chat"))).toHaveAttribute("aria-checked", "true")
      s.click(Locator.inside(card, radio("Ocean wallpaper")))
      // Another wallpaper drops Classic's own night fill, which would hide it.
      const ocean = {
        ...DEFAULT_THEME,
        name: "Custom",
        wallpaper: WALLPAPERS.find((w) => w.name === "Ocean")!.wallpaper,
        dark: { accent: "#64b5ef", bubble: ["#2b5278"] },
      }
      apply(ocean)
      s.expect(Locator.inside(card, radio("Ocean wallpaper"))).toHaveAttribute("aria-checked", "true")
      s.expect(radio("Classic")).toHaveAttribute("aria-checked", "false")
      s.click(Locator.inside(card, radio("Space")))
      const space = { ...ocean, wallpaper: { ...ocean.wallpaper, pattern: "space" as const } }
      apply(space)
      s.type(HtmlLocator.label("Pattern strength"), "80")
      apply({ ...space, wallpaper: { ...space.wallpaper, intensity: 80 } })
      s.click(Locator.inside(tiles, radio("None")))
      const { wallpaper: _, ...plain } = DEFAULT_THEME
      apply({ ...plain, name: "Custom", dark: ocean.dark })
      s.expect(HtmlLocator.label("Pattern strength")).toBeAbsent()
    }),
  )

  it.effect("Wallpaper: a photo is chosen, shown in the preview, and removed; a refused one shows why", () =>
    Effect.gen(function* () {
      const s = yield* scene(page("chat"))
      const file = new File(["x"], "beach.jpg", { type: "image/jpeg" })
      const upload = HtmlLocator.label("Upload photo")
      s.change(upload, { files: [file] }).expectExact(C.LoadWallpaperImage.make({ file }))
      s.resolve(C.LoadWallpaperImage, Message.FailedWallpaperImage({ reason: "That photo is too big." }))
      s.expect(alert).toHaveText("That photo is too big.")
      const image = "data:image/jpeg;base64,AAAA"
      s.change(upload, { files: [file] }).resolve(C.LoadWallpaperImage, Message.LoadedWallpaperImage({ image }))
      s.expectExact(C.SaveWallpaperImage.make({ image })).resolve(C.SaveWallpaperImage, Message.Ignored())
      s.expect(alert).toBeAbsent()
      s.expect(radio("My photo")).toHaveAttribute("aria-checked", "true")
      s.expect(Locator.inside(region("Wallpaper"), radio("Classic wallpaper"))).toHaveAttribute("aria-checked", "false")
      s.click(button("Remove photo"))
      s.expectExact(C.SaveWallpaperImage.make({ image: null })).resolve(C.SaveWallpaperImage, Message.Ignored())
      s.expect(radio("My photo")).toBeAbsent()
      s.expect(Locator.inside(region("Wallpaper"), radio("Classic wallpaper"))).toHaveAttribute("aria-checked", "true")
    }),
  )

  it("light/dark keeps the chat theme", () => {
    const s = Story.start(App, { ...props, route: page("chat") }).given(signedIn(page("chat"), { chatTheme: sunset }))
    s.send(Message.ChangedTheme({ theme: "dark" })).expectExact(C.ApplyTheme.make({ mode: "dark", theme: sunset }))
  })
})

describe("Settings in Arabic", () => {
  /** Runs like startup does: the page turns right to left, then English comes back after, pass or fail. */
  const inArabic = <A, E, R>(root: { lang: string; dir: string }, effect: Effect.Effect<A, E, R>) =>
    Effect.sync(() => applyLocale(root, "ar")).pipe(
      Effect.andThen(effect),
      Effect.ensuring(Effect.sync(() => applyLocale({ lang: "", dir: "" }, "en"))),
    )

  it.effect("the page is right to left; sections, page titles and Security read in Arabic", () => {
    const root = { lang: "en", dir: "ltr" }
    return inArabic(
      root,
      Effect.gen(function* () {
        assert.deepStrictEqual(root, { lang: "ar", dir: "rtl" })
        const s = yield* scene(page("security"), {
          sessions: [thisOne, session("ses_2", null), session("ses_3", "Chrome on Linux")],
        })
        const list = HtmlLocator.role("navigation", { name: "الإعدادات" })
        s.expect(list).toExist()
        for (const section of ["التطبيق", "البوتات", "الحساب"])
          s.expect(Locator.inside(list, region(section))).toExist()
        for (const title of ["الملف الشخصي", "محادثة", "اللغة", "حواسيبي", "بوتاتي", "الخصوصية والأمان"])
          s.expect(Locator.inside(list, link(new RegExp(title)))).toExist()
        s.expect(region("الخصوصية والأمان")).toExist()
        s.expect(HtmlLocator.role("listitem", { name: "This browser" })).toHaveText(/هذا الجهاز/)
        s.expect(button("تسجيل خروج جهاز غير معروف")).toExist()
        // A device name comes from the server and stays as it is.
        s.expect(button("تسجيل خروج Chrome on Linux")).toExist()
        s.expect(button("تسجيل الخروج من كل الجلسات الأخرى")).toExist()
        // Passwords that don't match: the error is in Arabic too.
        s.click(button("تغيير كلمة المرور"))
        s.expect(HtmlLocator.label("كلمة المرور الحالية")).toExist()
        s.type(HtmlLocator.label("كلمة المرور الحالية"), "old-pass-1")
        s.type(HtmlLocator.label("كلمة المرور الجديدة"), "new-pass-1")
        s.type(HtmlLocator.label("تأكيد كلمة المرور الجديدة"), "new-pass-2")
        s.click(Locator.inside(HtmlLocator.role("dialog", { name: "تغيير كلمة المرور" }), button("تغيير كلمة المرور")))
        s.expect(alert).toHaveText("كلمتا المرور الجديدتان غير متطابقتين.")
      }),
    )
  })

  it.effect("Chat › Theme: modes and preset names in Arabic", () =>
    inArabic(
      { lang: "en", dir: "ltr" },
      Effect.gen(function* () {
        const s = yield* scene(page("chat"))
        s.expect(region("محادثة")).toExist()
        s.expect(HtmlLocator.role("radio", { name: "داكن" })).toExist()
        s.expect(HtmlLocator.role("radio", { name: "كلاسيكي" })).toHaveAttribute("aria-checked", "true")
        s.expect(HtmlLocator.role("radio", { name: "غروب" })).toExist()
        s.expect(button("نسخ JSON المظهر")).toExist()
      }),
    ),
  )
})
