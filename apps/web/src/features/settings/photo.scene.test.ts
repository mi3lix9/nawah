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
const png = () => new File(["x"], "me.png", { type: "image/png" })

describe("my photo", () => {
  it.effect("choosing one uploads it, then shows the image with Remove photo", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(onMe())
      s.expect(myPhoto).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Remove photo" })).toBeAbsent()
      s.change(HtmlLocator.label("Change photo"), { files: [png()] })
      s.expectExact(C.SetAccountPhoto)
      s.resolve(C.SetAccountPhoto, Message.SavedMyPhoto({ person: aliPerson(T0) }))
      s.expectExact(C.LoadPhoto)
      s.resolve(C.LoadPhoto, Message.LoadedPhoto({ key: `p_ali:${T0}`, url: "blob:me" }))
      s.expect(myPhoto).toHaveAttribute("src", "blob:me")
      // the page, the Settings profile card, the list header and the bottom bar
      s.expect(Locator.and(Locator.tag("img"), Locator.attr("src", "blob:me"))).toHaveCount(4)
      s.expect(HtmlLocator.role("button", { name: "Remove photo" })).toExist()
    }),
  )

  it.effect("Remove photo brings back the initials", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(onMe({ photo: true }))
      s.expect(myPhoto).toHaveAttribute("src", "blob:me")
      s.click(HtmlLocator.role("button", { name: "Remove photo" }))
      s.expectExact(C.SetAccountPhoto)
      s.resolve(C.SetAccountPhoto, Message.SavedMyPhoto({ person: aliPerson(null) }))
      s.expect(myPhoto).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Remove photo" })).toBeAbsent()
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
      s.expect(inSheet(HtmlLocator.role("button", { name: "Remove photo" }))).toExist()
    }),
  )
})
