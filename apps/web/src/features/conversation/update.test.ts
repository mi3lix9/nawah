import type { Message } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { applyLive } from "@nawah/client"
import {
  applyMention,
  changeDraft,
  mentionCandidates,
  mentionQuery,
  retrySend,
  sendFailed,
  sendSucceeded,
  setReplyTo,
  submitDraft,
  threadKey,
} from "./update.ts"

const conv = "c_1"

const model = (): Model => {
  const m = initialModel({
    route: AppRoute.Conversation({ params: { conversationId: conv } }),
    sessionId: "s1",
    theme: "system",
    listWidth: 340,
    windowWidth: 1400,
    mobile: false,
    t3: false,
  })
  return { ...m, boot: "signed-in", store: { ...m.store, messages: { [conv]: [] } } }
}

const serverMessage = (body: string): Message => ({
  id: "m_1" as never,
  conversationId: conv as never,
  seq: 1,
  authorId: "p_ali" as never,
  forwardedFromName: null,
  deciderId: null,
  kind: "text",
  body,
  threadRootId: null,
  threadTitle: null,
  threadClosedAt: null,
  threadClosedBy: null,
  alsoSentToRoom: false,
  replyTo: null,
  mentions: [],
  reactions: [],
  replyCount: 0,
  lastReplyAt: null,
  botTurnId: null,
  ref: null,
  content: null,
  streaming: false,
  editedAt: null,
  deletedAt: null,
  createdAt: 1,
})

describe("sending", () => {
  it.effect("an empty draft sends nothing", () =>
    Effect.sync(() => {
      const r = submitDraft(changeDraft(model(), conv, "   "), conv, { conversationId: conv, threadRootId: null })
      assert.isNull(r.send)
    }),
  )

  it.effect("submit makes a pending message with a fresh clientId and clears the draft", () =>
    Effect.sync(() => {
      const r = submitDraft(changeDraft(model(), conv, " hello "), conv, { conversationId: conv, threadRootId: null })
      assert.deepStrictEqual(r.send, {
        clientId: "s1-0",
        conversationId: conv,
        body: "hello",
        threadRootId: null,
        alsoSentToRoom: false,
        replyToId: null,
      })
      assert.strictEqual(r.model.ui.drafts[conv], "")
      assert.strictEqual(r.model.ui.pending["s1-0"]?.body, "hello")
      const again = submitDraft(changeDraft(r.model, conv, "two"), conv, { conversationId: conv, threadRootId: null })
      assert.strictEqual(again.send?.clientId, "s1-1")
    }),
  )

  it.effect("a resend after a failure reuses the clientId and the message lands once", () =>
    Effect.sync(() => {
      const first = submitDraft(changeDraft(model(), conv, "hello"), conv, { conversationId: conv, threadRootId: null })
      const failed = sendFailed(first.model, "s1-0")
      assert.isTrue(failed.ui.pending["s1-0"]?.failed)

      const retry = retrySend(failed, "s1-0")
      assert.strictEqual(retry.send?.clientId, "s1-0", "same idempotency key")
      assert.isFalse(retry.model.ui.pending["s1-0"]?.failed)

      // The live stream delivers the message, then the resend's response returns the same one.
      const message = serverMessage("hello")
      const live = {
        ...retry.model,
        store: applyLive(retry.model.store, { _tag: "MessageUpserted", message }, { openConversationId: conv }),
      }
      const done = sendSucceeded(live, "s1-0", message)
      assert.strictEqual(done.store.messages[conv]!.length, 1)
      assert.deepStrictEqual(done.ui.pending, {})
    }),
  )

  it.effect("a thread reply carries 'Also send to room' and resets it", () =>
    Effect.sync(() => {
      const m0 = model()
      const root = serverMessage("root")
      const m1: Model = {
        ...m0,
        store: { ...m0.store, messages: { [conv]: [root] } },
        ui: { ...m0.ui, alsoSendToRoom: true },
      }
      const key = threadKey(root.id)
      const r = submitDraft(changeDraft(m1, key, "reply"), key, { conversationId: conv, threadRootId: root.id })
      assert.strictEqual(r.send?.threadRootId, root.id)
      assert.isTrue(r.send?.alsoSentToRoom)
      assert.isFalse(r.model.ui.alsoSendToRoom)
    }),
  )
})

describe("reply to a message", () => {
  it.effect("each composer has its own reply target; cancel clears only that one", () =>
    Effect.sync(() => {
      const m = setReplyTo(setReplyTo(model(), conv, "m_a"), threadKey("m_root"), "m_b")
      assert.deepStrictEqual(m.ui.replyingTo, { [conv]: "m_a", "t:m_root": "m_b" })
      assert.deepStrictEqual(setReplyTo(m, conv, null).ui.replyingTo, { "t:m_root": "m_b" })
      assert.deepStrictEqual(setReplyTo(m, conv, "m_c").ui.replyingTo[conv], "m_c", "a new target replaces the old")
    }),
  )

  it.effect("the send and the pending message carry it; it's cleared after send and kept for a retry", () =>
    Effect.sync(() => {
      const m = setReplyTo(changeDraft(model(), conv, "yes"), conv, "m_a")
      const r = submitDraft(m, conv, { conversationId: conv, threadRootId: null })
      assert.strictEqual(r.send?.replyToId, "m_a")
      assert.strictEqual(r.model.ui.pending["s1-0"]?.replyToId, "m_a")
      assert.deepStrictEqual(r.model.ui.replyingTo, {})
      assert.strictEqual(retrySend(sendFailed(r.model, "s1-0"), "s1-0").send?.replyToId, "m_a")
    }),
  )

  it.effect("an empty draft keeps the reply target", () =>
    Effect.sync(() => {
      const m = setReplyTo(model(), conv, "m_a")
      const r = submitDraft(m, conv, { conversationId: conv, threadRootId: null })
      assert.isNull(r.send)
      assert.strictEqual(r.model.ui.replyingTo[conv], "m_a")
    }),
  )
})

describe("@mentions", () => {
  const people = [
    { id: "p_ali", name: "Ali Al-Shaikh", handle: "ali", color: "#000", bot: false, photoUpdatedAt: null },
    { id: "p_hussein", name: "Hussein Al-Hakim", handle: "hussein", color: "#000", bot: false, photoUpdatedAt: null },
    { id: "p_hassan", name: "Hassan Kareem", handle: "hassan", color: "#000", bot: false, photoUpdatedAt: null },
    { id: "b_atlas", name: "Atlas", handle: "atlas", color: "#000", bot: true, photoUpdatedAt: null },
  ]

  it.effect("finds the @word being typed at the end", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(mentionQuery("hi @hus"), { query: "hus", start: 3 })
      assert.deepStrictEqual(mentionQuery("@"), { query: "", start: 0 })
      assert.isNull(mentionQuery("mail@host"))
      assert.isNull(mentionQuery("hi @hus "))
    }),
  )

  it.effect("offers this conversation's people and Bots, without me", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(
        mentionCandidates(people, "h", "p_ali").map((w) => w.handle),
        ["hussein", "hassan"],
      )
      assert.deepStrictEqual(
        mentionCandidates(people, "at", "p_ali").map((w) => w.handle),
        ["atlas"],
      )
      assert.deepStrictEqual(
        mentionCandidates(people, "al", "p_ali").map((w) => w.handle),
        ["hussein"],
        "matches a name part, never me",
      )
    }),
  )

  it.effect("picking replaces the token with the handle and a space", () =>
    Effect.sync(() => {
      assert.strictEqual(applyMention("hi @hus", 3, "hussein"), "hi @hussein ")
    }),
  )
})
