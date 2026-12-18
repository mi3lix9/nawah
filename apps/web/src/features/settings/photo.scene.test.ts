import type { Bot, BotWithStatus, Person, PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"

const T0 = 1_760_000_000_000
const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const
const route = AppRoute.SettingsPage({ params: { page: "profile" } })

const aliPerson = (photoUpdatedAt: number | null) =>
  ({ id: "p_ali", handle: "ali", displayName: "Ali", avatarColor: "#0f766e", photoUpdatedAt, createdAt: 0 }) as Person
const atlasBot = (photoUpdatedAt: number | null) =>
  ({
    id: "b_atlas",
    ownerId: "p_ali",
    handle: "atlas",
    displayName: "Atlas",
    connectorId: "k1",
    t3ProjectId: "t3p_nawah",
    t3ProjectName: "nawah",
    replyIn: "mention",
    photoUpdatedAt,
    createdAt: 0,
  }) as unknown as Bot

/** Ali on Settings › Profile (or `at`) with the Atlas Bot; `photo` sets my photo (loaded). */
const onMe = (o: { photo?: boolean; ui?: Partial<Model["ui"]>; at?: Model["route"] } = {}): Model => {
  const m = initialModel({ ...props, route: o.at ?? route })
  const me = {
    person: aliPerson(o.photo ? T0 : null),
    status: { presence: "online", dnd: false, custom: null },
  } as unknown as PersonWithStatus
  const atlas = { bot: atlasBot(null), status: { botId: "b_atlas", state: "idle", detail: null } } as BotWithStatus
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: { ...m.store, me, bots: [atlas] },
    ui: { ...m.ui, photos: o.photo ? { [`p_ali:${T0}`]: "blob:me" } : {}, ...o.ui },
  }
}

const myPhoto = HtmlLocator.role("img", { name: "My photo" })
const photoOptions = HtmlLocator.role("button", { name: "Photo options" })
const item = (name: string) => HtmlLocator.role("menuitem", { name })
const png = () => new File(["x"], "me.png", { type: "image/png" })

describe("my photo", () => {
  it.effect("choosing one uploads it, then shows the image with Remove photo", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(onMe())
      s.expect(myPhoto).toBeAbsent()
      s.expect(photoOptions).toBeAbsent()
      s.change(HtmlLocator.label("Change photo"), { files: [png()] })
      s.expectExact(C.SetAccountPhoto)
      s.resolve(C.SetAccountPhoto, Message.SavedMyPhoto({ person: aliPerson(T0) }))
      s.expectExact(C.LoadPhoto)
      s.resolve(C.LoadPhoto, Message.LoadedPhoto({ key: `p_ali:${T0}`, url: "blob:me" }))
      s.expect(myPhoto).toHaveAttribute("src", "blob:me")
      // the page, the Settings profile card, the list header and the bottom bar
      s.expect(Locator.and(Locator.tag("img"), Locator.attr("src", "blob:me"))).toHaveCount(4)
      s.click(photoOptions)
      s.expect(item("Remove photo")).toExist()
    }),
  )

  it.effect("Remove photo brings back the initials", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(onMe({ photo: true }))
      s.expect(myPhoto).toHaveAttribute("src", "blob:me")
      s.click(photoOptions)
      s.click(item("Remove photo"))
      s.expectExact(C.SetAccountPhoto)
      s.resolve(C.SetAccountPhoto, Message.SavedMyPhoto({ person: aliPerson(null) }))
      s.expect(myPhoto).toBeAbsent()
      s.expect(photoOptions).toBeAbsent()
      s.expect(HtmlLocator.label("Change photo")).toHaveAttribute("type", "file")
    }),
  )

  it.effect("without a bucket, the server's answer shows inline", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(onMe())
      s.change(HtmlLocator.label("Change photo"), { files: [png()] })
      s.expectExact(C.SetAccountPhoto)
      s.resolve(C.SetAccountPhoto, Message.FailedAccountPhoto({ botId: null, reason: "Photos need a bucket (S3_*)" }))
      s.expect(HtmlLocator.role("alert")).toHaveText("Photos need a bucket (S3_*)")
    }),
  )
})

describe("the photo menu on Profile", () => {
  it.effect("without a photo: the photo opens the file picker directly, no menu of one item", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(onMe())
      s.expect(HtmlLocator.role("menu")).toBeAbsent()
      s.expect(photoOptions).toBeAbsent()
      s.expect(HtmlLocator.label("Change photo")).toHaveAttribute("type", "file")
      s.expect(HtmlLocator.label("Change photo")).toHaveAttribute("accept", "image/*")
    }),
  )

  it.effect("with a photo the menu opens closed-first, below the photo", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(onMe({ photo: true }))
      s.expect(photoOptions).toHaveAttribute("aria-expanded", "false")
      s.click(photoOptions)
      s.expect(photoOptions).toHaveAttribute("aria-expanded", "true")
      s.expect(HtmlLocator.role("menu")).toHaveAttribute("class", /top-full/)
    }),
  )

  it.effect("with a photo: View photo opens it full size in a dialog, and Escape closes the menu", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(onMe({ photo: true }))
      s.click(photoOptions)
      s.expect(item("Change photo")).toExist()
      s.expect(item("Remove photo")).toExist()
      s.click(item("View photo"))
      s.expect(HtmlLocator.role("menu")).toBeAbsent()
      s.expect(Locator.inside(HtmlLocator.role("dialog"), HtmlLocator.role("img", { name: "Ali" }))).toHaveAttribute(
        "src",
        "blob:me",
      )
      s.fireDocument("keydown", { key: "Escape" })
      s.expect(HtmlLocator.role("dialog")).toBeAbsent()
      s.click(photoOptions)
      s.fireDocument("keydown", { key: "Escape" })
      s.expect(HtmlLocator.role("menu")).toBeAbsent()
    }),
  )
})

describe("a Bot's photo", () => {
  it.effect("its owner uploads one in Bot settings; it shows there", () =>
    Effect.gen(function* () {
      const bots = AppRoute.SettingsPage({ params: { page: "bots" } })
      const s = yield* HtmlScene.make(App, { ...props, route: bots })
      s.given(
        onMe({
          at: bots,
          ui: {
            sheet: {
              _tag: "BotSettings",
              botId: "b_atlas",
              displayName: "Atlas",
              chatMode: "threads",
              guestAccess: "off",
              replyIn: "mention",
              runtimeMode: "auto",
              model: null,
            },
          },
        }),
      )
      const inSheet = (l: Locator.Locator) => Locator.inside(HtmlLocator.role("dialog"), l)
      s.expect(HtmlLocator.role("img", { name: "Atlas photo" })).toBeAbsent()
      s.change(inSheet(HtmlLocator.label("Change photo")), { files: [png()] })
      s.expectExact(C.SetAccountPhoto)
      s.resolve(C.SetAccountPhoto, Message.SavedBotPhoto({ bot: atlasBot(T0) }))
      s.expectExact(C.LoadPhoto)
      s.resolve(C.LoadPhoto, Message.LoadedPhoto({ key: `b_atlas:${T0}`, url: "blob:atlas" }))
      s.expect(HtmlLocator.role("img", { name: "Atlas photo" })).toHaveAttribute("src", "blob:atlas")
      s.click(inSheet(photoOptions))
      s.expect(inSheet(item("View photo"))).toExist()
      s.expect(inSheet(item("Remove photo"))).toExist()
    }),
  )
})
