import type { Approval, BotWithStatus, Message as ChatMessage, PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { timeLabel } from "../../app/select.ts"
import { ackComposers } from "../conversation/editor.testing.ts"

// D14: only the Bot's owner gets the approval buttons; everyone else sees who it waits for.
const person = (id: string, name: string): PersonWithStatus =>
  ({
    person: { id, handle: id, displayName: name, avatarColor: "#0f766e", photoUpdatedAt: null, createdAt: 0 },
    status: { presence: "online", dnd: false, custom: null },
  }) as never

const hussein = person("p_hussein", "Hussein Al-Hakim")
const ali = person("p_ali", "Ali Al-Shaikh")
const bot = {
  bot: { id: "b_rev", ownerId: "p_hussein", handle: "reviewer", displayName: "Reviewer", t3ProjectName: "nawah" },
  status: { botId: "b_rev", state: "needs-you", detail: null },
} as unknown as BotWithStatus
const approval = {
  id: "a1",
  botId: "b_rev",
  state: "pending",
  summary: "Merge PR #412",
  tool: "Bash",
  detail: "gh pr merge 412",
  decidedBy: null,
} as unknown as Approval
const card = {
  id: "m1",
  conversationId: "c1",
  seq: 1,
  authorId: "b_rev",
  kind: "approval",
  body: "Merge PR #412",
  ref: "a1",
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

const signedInAs = (me: PersonWithStatus): Model => {
  const m = initialModel({ ...props, route })
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: {
      ...m.store,
      me,
      approvals: { a1: approval },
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
          members: { people: [hussein, ali], bots: [bot] },
          lastReadSeq: 1,
        } as never,
      },
      messages: { c1: [card] },
    },
  }
}

const allow = HtmlLocator.role("button", { name: "Allow once" })
const group = HtmlLocator.role("group", { name: /^Approval: Merge PR #412/ })

describe("ApprovalCard access (D14)", () => {
  it.effect("someone else sees no buttons and who it waits for", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, signedInAs(ali))
      s.expect(allow).toBeAbsent()
      s.expect(HtmlLocator.role("button", { name: "Deny" })).toBeAbsent()
      s.expect(group).toHaveText(/Waiting for Hussein/)
    }),
  )

  it.effect("the owner gets Allow once, Always allow and Deny", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, signedInAs(hussein))
      s.expect(allow).toExist()
      s.expect(HtmlLocator.role("button", { name: "Always allow" })).toExist()
      s.expect(HtmlLocator.role("button", { name: "Deny" })).toExist()
    }),
  )
})

describe("ApprovalCard without the approval (not the owner, real server)", () => {
  const withBody = (me: PersonWithStatus, body: string): Model => {
    const m = signedInAs(me)
    return { ...m, store: { ...m.store, approvals: {}, messages: { c1: [{ ...card, body }] } } }
  }
  const unknownGroup = HtmlLocator.role("group", { name: /^Approval: from Reviewer/ })

  it.effect("an open request says who it waits for", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withBody(ali, "Needs approval"))
      s.expect(unknownGroup).toHaveText(/Waiting for Hussein/)
      s.expect(allow).toBeAbsent()
    }),
  )

  it.effect("the owner sees how it closed before approvals.get answers", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withBody(hussein, "Denied"))
      s.expect(unknownGroup).toHaveText(/Denied/)
      s.expect(allow).toBeAbsent()
    }),
  )

  it.effect("a closed request reads as closed, not pending", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withBody(ali, "Denied"))
      s.expect(unknownGroup).toHaveText(/Denied/)
    }),
  )
})

describe("ApprovalCard labels (QA)", () => {
  it.effect("two cards from one Bot get different screen-reader names", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = signedInAs(ali)
      const second = { ...card, id: "m2", seq: 2, ref: "a2", createdAt: 3_600_000 } as unknown as ChatMessage
      ackComposers(s, { ...m, store: { ...m.store, approvals: {}, messages: { c1: [card, second] } } })
      s.expect(HtmlLocator.role("group", { name: /^Approval: from Reviewer/ })).toHaveCount(2)
      s.expect(HtmlLocator.role("group", { name: `Approval: from Reviewer, ${timeLabel(0)}` })).toHaveCount(1)
    }),
  )

  it.effect("always-allow reads Always allowed, live and after a reload", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = signedInAs(hussein)
      const allowed = { ...approval, state: "allowed", decidedBy: "p_hussein" } as unknown as Approval
      ackComposers(s, {
        ...m,
        store: { ...m.store, approvals: { a1: allowed }, messages: { c1: [{ ...card, body: "Always allowed" }] } },
      })
      s.expect(group).toHaveText(/Always allowed by you/)
    }),
  )
})
