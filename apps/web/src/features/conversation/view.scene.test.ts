import { MAX_BODY, type Message as ChatMessage, type PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"

// QA: a 20,000-character edit blanked the page. Over MAX_BODY, Save and Send wait.
const ali = {
  person: { id: "p_ali", handle: "ali", displayName: "Ali", avatarColor: "#0f766e", createdAt: 0 },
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

const props = { sessionId: "s1", theme: "system", listWidth: 340, mobile: false, t3: false } as const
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
            kind: "group-chat",
            roomId: null,
            groupId: null,
            botId: null,
            title: "Ship",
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
      s.given(open({ editing: { messageId: "m1", body: tooLong } }))
      s.expect(save).toBeDisabled()
      s.expect(HtmlLocator.role("alert")).toHaveText(/8,001 \/ 8,000/)
      s.given(open({ editing: { messageId: "m1", body: "x".repeat(MAX_BODY) } }))
      s.expect(save).toBeDisabled(false)
    }),
  )

  it.effect("Send is disabled over 8,000 characters", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(open({ drafts: { c1: tooLong } }))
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
      s.given({ ...base, store: { ...base.store, messages: { c1: list } } })
      s.expect(menu).toHaveAttribute("class", /bottom-8/)
      s.given({ ...base, store: { ...base.store, messages: { c1: list } }, ui: { ...base.ui, menuFor: "m0" } })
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
      s.given({
        ...base,
        route: groupRoute,
        store: {
          ...base.store,
          groups: {
            g1: {
              group: { id: "g1", name: "Family", ownerId: "p_ali", createdAt: 0 },
              sections: [],
              rooms: [
                {
                  room: { id: "r1", groupId: "g1", sectionId: null, conversationId: "c1", name: "family", topic: null },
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
