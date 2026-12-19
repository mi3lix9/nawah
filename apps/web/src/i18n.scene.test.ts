import type { Message as ChatMessage, PersonWithStatus } from "@nawah/contracts"
import { parityIssues, setLocale } from "@nawah/ui"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "./app/App.ts"
import * as C from "./app/commands.ts"
import { Message } from "./app/messages.ts"
import { initialModel, type Model } from "./app/model.ts"
import { AppRoute } from "./app/route.ts"
import { ackComposers } from "./features/conversation/editor.testing.ts"
import { allAr, allEn } from "./i18n.ts"

const ali = {
  person: { id: "p_ali", handle: "ali", displayName: "Ali", avatarColor: "#0f766e", createdAt: 0 },
  status: { presence: "online", dnd: false, custom: null },
} as unknown as PersonWithStatus
const sara = {
  person: { id: "p_sara", handle: "sara", displayName: "سارة", avatarColor: "#7c3aed", createdAt: 0 },
  status: { presence: "online", dnd: false, custom: null },
} as unknown as PersonWithStatus
const hello = {
  id: "m1",
  conversationId: "c1",
  seq: 1,
  authorId: "p_sara",
  kind: "text",
  body: "مرحبا، check the PR",
  ref: null,
  threadRootId: null,
  alsoSentToRoom: false,
  mentions: [],
  reactions: [],
  replyCount: 2,
  lastReplyAt: null,
  botTurnId: null,
  streaming: false,
  editedAt: null,
  deletedAt: null,
  createdAt: 0,
} as unknown as ChatMessage

const language = AppRoute.SettingsPage({ params: { page: "language" } })

const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const

const signedIn = (route: Model["route"]): Model => {
  const m = initialModel({ ...props, route })
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: {
      ...m.store,
      me: ali,
      conversations: {
        c1: {
          conversation: { id: "c1", kind: "chat", roomId: null, groupId: null, botId: null, createdAt: 0 },
          members: { people: [ali, sara], bots: [], guests: [], former: [] },
          lastReadSeq: 1,
        } as never,
      },
      messages: { c1: [hello] },
    },
  }
}

/** Runs a scene in Arabic and puts English back after, pass or fail. */
const inArabic = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.sync(() => setLocale("ar")).pipe(Effect.andThen(effect), Effect.ensuring(Effect.sync(() => setLocale("en"))))

describe("web catalog", () => {
  it("Arabic has every key, every plural form and the same {placeholders}", () => {
    assert.deepStrictEqual(parityIssues(allEn, allAr), [])
  })
})

describe("Arabic", () => {
  it.effect("the shell and an open chat are in Arabic; a message body reads its own direction", () =>
    inArabic(
      Effect.gen(function* () {
        const route = AppRoute.Conversation({ params: { conversationId: "c1" } })
        const s = yield* HtmlScene.make(App, { ...props, route })
        ackComposers(s, signedIn(route))
        // The chat list shows beside the chat, with its search.
        s.expect(HtmlLocator.role("searchbox", { name: "ابحث عن محادثة أو مجموعة" })).toExist()
        // An empty composer's send circle is the mic (hold to record), with the paperclip in the pill.
        s.expect(HtmlLocator.role("button", { name: "اضغط مطولًا لتسجيل رسالة صوتية" })).toExist()
        s.expect(HtmlLocator.role("button", { name: "إرفاق" })).toExist()
        s.expect(Locator.text("ردّان", { exact: true })).toExist()
        s.expect(Locator.and(Locator.attr("data-bubble"), Locator.attr("dir", "auto"))).toHaveText(/مرحبا/)
      }),
    ),
  )

  it.effect("Settings › Language is in Arabic, with each language in its own name", () =>
    inArabic(
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(App, { ...props, route: language })
        s.given(signedIn(language))
        s.expect(HtmlLocator.role("radiogroup", { name: "اللغة" })).toExist()
        s.expect(HtmlLocator.role("radio", { name: "النظام" })).toExist()
        s.expect(HtmlLocator.role("radio", { name: "English" })).toExist()
        s.expect(HtmlLocator.role("radio", { name: "العربية" })).toExist()
      }),
    ),
  )
})

describe("Language choice", () => {
  it.effect("picking العربية saves the choice and reloads", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: language })
      s.given(signedIn(language))
      const choice = (name: string) =>
        Locator.inside(HtmlLocator.role("radiogroup", { name: "Language" }), HtmlLocator.role("radio", { name }))
      s.expect(choice("System")).toHaveAttribute("aria-checked", "true")
      s.click(choice("العربية")).expectExact(C.ApplyLocale).resolve(C.ApplyLocale, Message.Ignored())
      s.expect(choice("العربية")).toHaveAttribute("aria-checked", "true")
    }),
  )
})
