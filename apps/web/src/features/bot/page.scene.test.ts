import type { BotWithStatus, Message as ChatMessage, PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { HTML_CSP } from "@nawah/client"
import { App } from "../../app/App.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { ackComposers } from "../conversation/editor.testing.ts"
import { GuardPage, pageToken } from "./page.ts"

const ali = {
  person: {
    id: "p_ali",
    handle: "ali",
    displayName: "Ali Al-Shaikh",
    avatarColor: "#0f766e",
    photoUpdatedAt: null,
    createdAt: 0,
  },
  status: { presence: "online", dnd: false, custom: null },
} as unknown as PersonWithStatus
const atlas = {
  bot: {
    id: "b_atlas",
    ownerId: "p_ali",
    handle: "atlas",
    displayName: "Atlas",
    t3ProjectName: "nawah",
    chatMode: "single",
  },
  status: { botId: "b_atlas", state: "working", detail: null },
} as unknown as BotWithStatus

const msg = (over: Partial<Record<keyof ChatMessage, unknown>>) =>
  ({
    id: "m_q",
    conversationId: "c_bot",
    seq: 1,
    authorId: "p_ali",
    kind: "text",
    body: "why does checkout flake?",
    ref: null,
    threadRootId: null,
    alsoSentToRoom: false,
    replyTo: null,
    mentions: [],
    reactions: [],
    replyCount: 0,
    lastReplyAt: null,
    botTurnId: null,
    streaming: false,
    editedAt: null,
    deletedAt: null,
    createdAt: 0,
    ...over,
  }) as unknown as ChatMessage

const ask = msg({})
const page = msg({
  id: "m_p",
  seq: 2,
  authorId: "b_atlas",
  kind: "bot-html",
  body: "<!doctype html><h1>Checkout tests</h1><script>parent.document</script>",
  ref: "Test report",
  botTurnId: "t1",
})
// What a server that copies the body into the excerpt would send: the quote must still show the title.
const quoting = msg({
  id: "m_q2",
  seq: 3,
  body: "nice",
  replyTo: { id: "m_p", authorId: "b_atlas", excerpt: "<!doctype html><h1>Checkout", deleted: false },
})

const props = { sessionId: "s1", theme: "dark", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const
const route = AppRoute.Conversation({ params: { conversationId: "c_bot" } })

const withFlow = (flow: ReadonlyArray<ChatMessage>): Model => {
  const m = initialModel({ ...props, route })
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: {
      ...m.store,
      me: ali,
      bots: [atlas],
      conversations: {
        c_bot: {
          conversation: {
            id: "c_bot",
            kind: "bot-chat",
            roomId: null,
            groupId: null,
            botId: "b_atlas",
            title: null,
            createdAt: 0,
          },
          members: { people: [ali], bots: [atlas], guests: [], former: [] },
          lastReadSeq: 9,
        } as never,
      },
      messages: { c_bot: flow },
    },
  }
}

const card = HtmlLocator.role("group", { name: "Page: Test report" })
const frame = Locator.inside(card, Locator.tag("iframe"))
const csp = `<!doctype html><html style="color-scheme:dark"><head><meta http-equiv="Content-Security-Policy" content="${HTML_CSP}">`
const startsWith = (s: string) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)

describe("A Bot's HTML page", () => {
  it.effect("shows in a card: a sandboxed iframe (scripts only) whose srcdoc opens with the CSP", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withFlow([ask, page, quoting]))
      s.expectMount(frame, GuardPage({ fit: true, token: pageToken("m_p", "dark", false) }))
      s.expect(frame).toHaveAttribute("sandbox", "allow-scripts")
      s.expect(frame).toHaveAttribute("srcdoc", startsWith(csp))
      s.expect(frame).toHaveAttribute("referrerpolicy", "no-referrer")
      // The HTML is never part of the app's own DOM, nor shown as text.
      s.expect(Locator.text("Checkout tests", { exact: false })).toBeAbsent()
      // A reply quoting it shows the title.
      s.expect(Locator.text("📄 Test report", { exact: true })).toExist()
    }),
  )

  it.effect("Open full screen shows the same sandboxed page in a dialog", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withFlow([ask, page]))
      s.expectMount(frame, GuardPage({ fit: true, token: pageToken("m_p", "dark", false) }))
      s.click(Locator.inside(card, HtmlLocator.role("button", { name: "Open full screen" })))
      const dialog = HtmlLocator.role("dialog", { name: "Test report" })
      const full = Locator.inside(dialog, Locator.tag("iframe"))
      s.expect(full).toHaveAttribute("sandbox", "allow-scripts")
      s.expect(full).toHaveAttribute("srcdoc", startsWith(csp))
      // Full screen is guarded too: a page that navigates away is restored, then emptied.
      s.expectMount(full, GuardPage({ fit: false, token: pageToken("m_p", "dark", true) }))
    }),
  )
})
