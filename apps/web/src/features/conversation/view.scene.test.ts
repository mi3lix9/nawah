import { MAX_BODY, type Message as ChatMessage, type PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { ackComposers } from "./editor.testing.ts"

// QA: a 20,000-character edit blanked the page. Over MAX_BODY, Save and Send wait.
const ali = {
  person: {
    id: "p_ali",
    handle: "ali",
    displayName: "Ali",
    avatarColor: "#0f766e",
    photoUpdatedAt: null,
    createdAt: 0,
  },
  status: { presence: "online", dnd: false, custom: null },
} as unknown as PersonWithStatus
const mine = {
  id: "m1",
  conversationId: "c1",
  seq: 1,
  authorId: "p_ali",
  kind: "text",
  body: "hi",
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
} as unknown as ChatMessage

const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const
const route = AppRoute.Conversation({ params: { conversationId: "c1" } })

const open = (ui: Partial<Model["ui"]>): Model => {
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
          conversation: {
            id: "c1",
            kind: "chat",
            roomId: null,
            groupId: null,
            botId: null,
            createdAt: 0,
          },
          members: { people: [ali], bots: [] },
          lastReadSeq: 1,
        } as never,
      },
      messages: { c1: [mine] },
    },
    ui: { ...m.ui, ...ui },
  }
}

const save = HtmlLocator.role("button", { name: "Save" })
const send = HtmlLocator.role("button", { name: "Send" })
const tooLong = "x".repeat(MAX_BODY + 1)

describe("message length cap", () => {
  it.effect("Save is disabled over 8,000 characters and says why", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, open({ editing: { messageId: "m1", body: tooLong } }))
      s.expect(save).toBeDisabled()
      s.expect(HtmlLocator.role("alert")).toHaveText(/8,001 \/ 8,000/)
      ackComposers(s, open({ editing: { messageId: "m1", body: "x".repeat(MAX_BODY) } }))
      s.expect(save).toBeDisabled(false)
    }),
  )

  it.effect("Send is disabled over 8,000 characters", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, open({ drafts: { c1: tooLong } }))
      s.expect(send).toBeDisabled()
      s.expect(HtmlLocator.role("alert")).toHaveText(/8,001 \/ 8,000/)
    }),
  )
})

describe("message menu near the composer (QA: clipped)", () => {
  const menu = HtmlLocator.role("menu", { name: "Message actions" })

  it.effect("opens upward for the newest messages, downward for older ones", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const list = Array.from(
        { length: 6 },
        (_, i) => ({ ...mine, id: `m${i}`, seq: i + 1, createdAt: i * 600_000 }) as unknown as ChatMessage,
      )
      const base = open({ menuFor: "m5" })
      ackComposers(s, { ...base, store: { ...base.store, messages: { c1: list } } })
      s.expect(menu).toHaveAttribute("class", /bottom-8/)
      ackComposers(s, { ...base, store: { ...base.store, messages: { c1: list } }, ui: { ...base.ui, menuFor: "m0" } })
      s.expect(menu).toHaveAttribute("class", /top-8/)
    }),
  )
})

describe("one-room Group header (QA)", () => {
  it.effect("says 1 member, not 1 members", () =>
    Effect.gen(function* () {
      const groupRoute = AppRoute.Group({ params: { groupId: "g1" } })
      const s = yield* HtmlScene.make(App, { ...props, route: groupRoute })
      const base = open({})
      ackComposers(s, {
        ...base,
        route: groupRoute,
        store: {
          ...base.store,
          groups: {
            g1: {
              group: { id: "g1", name: "Family", ownerId: "p_ali", photoUpdatedAt: null, createdAt: 0 },
              sections: [],
              rooms: [
                {
                  room: {
                    id: "r1",
                    groupId: "g1",
                    sectionId: null,
                    conversationId: "c1",
                    name: "family",
                    topic: null,
                  },
                  unread: false,
                  mentioned: false,
                },
              ],
              members: [],
              me: {},
            } as never,
          },
          conversations: {
            c1: {
              ...base.store.conversations["c1"]!,
              conversation: {
                ...base.store.conversations["c1"]!.conversation,
                kind: "room",
                groupId: "g1",
                roomId: "r1",
              },
            } as never,
          },
        },
      })
      s.expect(Locator.text("1 member", { exact: true })).toExist()
    }),
  )
})

describe("bubbles", () => {
  const sara = {
    person: {
      id: "p_sara",
      handle: "sara",
      displayName: "Sara",
      avatarColor: "#7c3aed",
      photoUpdatedAt: null,
      createdAt: 0,
    },
    status: { presence: "online", dnd: false, custom: null },
  } as unknown as PersonWithStatus
  const at = (id: string, authorId: string, body: string, createdAt: number, over: object = {}) =>
    ({ ...mine, id, authorId, body, createdAt, ...over }) as unknown as ChatMessage
  const withList = (list: ReadonlyArray<ChatMessage>) => {
    const base = open({})
    const c1 = base.store.conversations["c1"]!
    return {
      ...base,
      store: {
        ...base.store,
        conversations: { c1: { ...c1, members: { people: [ali, sara], bots: [] } } },
        messages: { c1: list },
      },
    }
  }
  const row = (name: string) => Locator.and(Locator.tag("li"), Locator.attr("aria-label", new RegExp(`^${name},`)))

  it.effect(
    "mine sit right in the theme bubble (accent or gradient); others left with the name on the first of a run",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(App, { ...props, route })
        ackComposers(
          s,
          withList([
            at("m1", "p_sara", "first", 0),
            at("m2", "p_sara", "second", 60_000),
            at("m3", "p_ali", "mine", 120_000),
          ]),
        )
        s.expect(row("Sara")).toHaveCount(2)
        s.expect(Locator.and(row("Sara"), Locator.attr("data-side", "other"))).toHaveCount(2)
        s.expect(Locator.and(row("Ali"), Locator.attr("data-side", "me"))).toExist()
        // The name shows once in the list (first of the run); the chat header names Sara too.
        s.expect(Locator.inside(Locator.tag("li"), Locator.text("Sara", { exact: true }))).toHaveCount(1)
        const bubble = (cls: RegExp) => Locator.and(Locator.attr("data-bubble"), Locator.attr("class", cls))
        s.expect(bubble(/\bbubble-me\b/)).toHaveText("mine")
        s.expect(bubble(/bg-\[var\(--surface-2\)\]/)).toHaveCount(2)
      }),
  )

  it.effect("a body renders as Markdown, and an approval stays a card", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(
        s,
        withList([
          at("m1", "p_sara", "**ship** it", 0),
          at("m2", "p_sara", "Needs approval", 60_000, { kind: "approval", ref: "a1" }),
        ]),
      )
      s.expect(Locator.and(Locator.tag("strong"), Locator.text("ship", { exact: true }))).toExist()
      s.expect(Locator.attr("data-bubble")).toHaveCount(1)
    }),
  )
})

describe("reply to a message", () => {
  const sara = {
    person: { id: "p_sara", handle: "sara", displayName: "Sara", avatarColor: "#7c3aed", createdAt: 0 },
    status: { presence: "online", dnd: false, custom: null },
  } as unknown as PersonWithStatus
  const theirs = { ...mine, id: "m_s", authorId: "p_sara", body: "Dinner at 8?\nOr 9", createdAt: 0 } as ChatMessage
  const withList = (list: ReadonlyArray<ChatMessage>, ui: Partial<Model["ui"]> = {}) => {
    const base = open(ui)
    const c1 = base.store.conversations["c1"]!
    return {
      ...base,
      store: {
        ...base.store,
        conversations: { c1: { ...c1, members: { people: [ali, sara], bots: [] } } },
        messages: { c1: list },
      },
    }
  }
  const strip = HtmlLocator.role("status", { name: "Reply" })
  const quote = (name: string) => HtmlLocator.role("button", { name: `Show the message from ${name}` })

  it.effect("Reply sets the composer's strip: who, a one-line excerpt, and ✕ cancels it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withList([theirs]))
      s.expect(strip).toBeAbsent()
      s.click(HtmlLocator.role("button", { name: "Reply" })).resolve(C.FocusComposer, Message.Ignored())
      s.expect(strip).toHaveText(/Replying to Sara\s*Dinner at 8\? Or 9/)
      s.click(HtmlLocator.role("button", { name: "Cancel reply" }))
      s.expect(strip).toBeAbsent()
    }),
  )

  it.effect("a reply shows the quote above its body, on both sides; a deleted one says so", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const replyTo = { id: "m_s", authorId: "p_sara", excerpt: "Dinner at 8?", deleted: false }
      ackComposers(
        s,
        withList([
          theirs,
          { ...mine, id: "m_r", body: "8 works", createdAt: 60_000, replyTo } as ChatMessage,
          {
            ...mine,
            id: "m_d",
            authorId: "p_sara",
            body: "late",
            createdAt: 120_000,
            replyTo: { id: "m_x", authorId: "p_ali", excerpt: "", deleted: true },
          } as ChatMessage,
        ]),
      )
      s.expect(quote("Sara")).toHaveText(/Sara\s*Dinner at 8\?/)
      s.expect(
        Locator.inside(quote("Ali"), Locator.and(Locator.tag("span"), Locator.attr("class", /italic/))),
      ).toHaveText("Message deleted")
      s.click(quote("Sara"))
        .expectExact(C.ShowMessage.make({ messageId: "m_s", pane: "main" }))
        .resolve(C.ShowMessage, Message.Ignored())
    }),
  )
})
