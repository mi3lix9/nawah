import { MAX_BODY } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Story } from "effect/ui/testing"
import { NawahClient } from "../client/NawahClient.ts"
import { App, routeLoads } from "./App.ts"
import * as C from "./commands.ts"
import { Message } from "./messages.ts"
import { initialModel, type Model } from "./model.ts"
import { AppRoute } from "./route.ts"

const props = {
  route: AppRoute.Home(),
  sessionId: "s1",
  theme: "system",
  listWidth: 340,
  mobile: false,
  t3: false,
} as const

/** A signed-in App on `route`, with nothing pending. */
export const signedIn = (route: AppRoute = AppRoute.Home(), f: (m: Model) => Model = (m) => m) => {
  const base = initialModel({ ...props, route })
  return Story.start(App, { ...props, route }).given(f({ ...base, boot: "signed-in", connection: "online" }))
}

describe("App session", () => {
  it("a session the server ended returns to sign-in and says why", () => {
    const s = signedIn().send(Message.EndedSession())
    assert.strictEqual(s.model.boot, "signed-out")
    assert.strictEqual(s.model.ui.toast?.text, "Your session ended. Sign in again.")
    s.expectExact(C.ExpireToast)
  })
})

describe("routeLoads", () => {
  it("an unknown conversation id loads it, and its failure shows Not found until the route changes", () => {
    const route = AppRoute.Conversation({ params: { conversationId: "c_nope" } })
    const s = signedIn(route)
    const loads = routeLoads(s.model)
    assert.deepStrictEqual(
      loads.map((c) => c.name),
      ["OpenConversation"],
    )
    s.send(Message.FailedLoad({ id: "c_nope" }))
    assert.strictEqual(s.model.ui.missing, "c_nope")
    s.send(Message.ChangedRoute({ route: AppRoute.Home() }))
    assert.isNull(s.model.ui.missing)
  })

  it("loads nothing before sign-in", () => {
    const route = AppRoute.Conversation({ params: { conversationId: "c_1" } })
    assert.deepStrictEqual(routeLoads({ ...signedIn(route).model, boot: "signed-out" }), [])
  })
})

const roomView = (id: string) => ({
  conversation: {
    id: id as never,
    kind: "room" as const,
    groupId: "g_1" as never,
    roomId: `r_${id}` as never,
    botId: null,
    title: null,
    createdAt: 0,
  },
  members: { people: [], bots: [] },
  lastReadSeq: 0,
})

describe("LoadedConversation", () => {
  it("redirects a room's conversation route to the room", () => {
    const s = signedIn(AppRoute.Conversation({ params: { conversationId: "c_room" } }))
    s.send(Message.LoadedConversation({ view: roomView("c_room"), messages: [] }))
    assert.strictEqual(s.pending.length, 1)
  })

  it("a late answer for another conversation doesn't drag me away", () => {
    const s = signedIn(AppRoute.Conversation({ params: { conversationId: "c_now" } }))
    s.send(Message.LoadedConversation({ view: roomView("c_before"), messages: [] }))
    s.expectNone()
  })
})

describe("Bots", () => {
  it("deleting a Bot says Bot deleted", () => {
    const s = signedIn(AppRoute.Me())
    s.send(Message.ClickedDeleteBot({ botId: "b_1" })).expectExact(C.DeleteBot)
    s.resolve(C.DeleteBot, Message.DeletedBot())
    assert.strictEqual(s.model.ui.toast?.text, "Bot deleted")
  })
})

describe("in-flight guard (D8)", () => {
  const withName = (m: Model): Model => ({ ...m, ui: { ...m.ui, newGroupName: "Team" } })

  it("a second Create Group while the first runs does nothing", () => {
    const s = signedIn(AppRoute.New(), withName)
    s.send(Message.SubmittedGroup())
      .expectExact(C.CreateGroup)
      .keepPending(C.CreateGroup)
      .send(Message.SubmittedGroup())
      .expectExact(C.CreateGroup)
    // a failure frees it for a retry
    s.resolve(C.CreateGroup, Message.Failed({ reason: "Offline", busy: "create-group" }))
    s.expectExact(C.ExpireToast).keepPending(C.ExpireToast)
    s.send(Message.SubmittedGroup()).expectExact(C.ExpireToast, C.CreateGroup)
  })

  it("decide, join, stop, room, group chat and Bot are guarded too", () => {
    const decide = Message.ClickedDecide({ approvalId: "a1", decision: "allow-once" })
    signedIn().send(decide).expectExact(C.Decide).keepPending(C.Decide).send(decide).expectExact(C.Decide)
    const join = Message.ClickedJoin({ code: "abc" })
    signedIn().send(join).expectExact(C.Join).keepPending(C.Join).send(join).expectExact(C.Join)
    const stop = Message.ClickedStop({ botId: "b1", turnId: "t1" })
    signedIn().send(stop).expectExact(C.StopBot).keepPending(C.StopBot).send(stop).expectExact(C.StopBot)
    const room = (m: Model): Model => ({
      ...m,
      ui: { ...m.ui, sheet: { _tag: "AddRoom", groupId: "g1", name: "dev", sectionId: "" } },
    })
    signedIn(AppRoute.Home(), room)
      .send(Message.SubmittedRoom())
      .expectExact(C.CreateRoom)
      .keepPending(C.CreateRoom)
      .send(Message.SubmittedRoom())
      .expectExact(C.CreateRoom)
    const picked = (m: Model): Model => ({
      ...m,
      ui: { ...m.ui, newPicked: [{} as never, {} as never].map((_, i) => ({ person: { id: `p${i}` } }) as never) },
    })
    signedIn(AppRoute.New(), picked)
      .send(Message.SubmittedGroupChat())
      .expectExact(C.CreateGroupChat)
      .keepPending(C.CreateGroupChat)
      .send(Message.SubmittedGroupChat())
      .expectExact(C.CreateGroupChat)
    const bot = (m: Model): Model => ({
      ...m,
      store: { ...m.store, projects: { k1: [{ id: "pr1" } as never] } },
      ui: {
        ...m.ui,
        bot: { connectorId: "k1", projectId: "", handle: "atlas", displayName: "Atlas", replyIn: "mention" },
      },
    })
    signedIn(AppRoute.New(), bot)
      .send(Message.SubmittedBot())
      .expectExact(C.CreateBot)
      .keepPending(C.CreateBot)
      .send(Message.SubmittedBot())
      .expectExact(C.CreateBot)
  })
})

describe("editing", () => {
  it("a failed edit puts the text back in the editor", () => {
    const editing = (m: Model): Model => ({ ...m, ui: { ...m.ui, editing: { messageId: "m1", body: "fixed typo" } } })
    const s = signedIn(AppRoute.Home(), editing).send(Message.SubmittedEdit()).expectExact(C.Edit)
    s.resolve(C.Edit, Message.FailedEdit({ messageId: "m1", body: "fixed typo", reason: "Offline" }))
    assert.deepStrictEqual(s.model.ui.editing, { messageId: "m1", body: "fixed typo" })
    assert.strictEqual(s.model.ui.toast?.text, "Offline")
  })

  it("Enter over the length limit neither saves nor sends", () => {
    const long = "x".repeat(MAX_BODY + 1)
    const s = signedIn(AppRoute.Conversation({ params: { conversationId: "c1" } }), (m) => ({
      ...m,
      ui: { ...m.ui, editing: { messageId: "m1", body: long }, drafts: { c1: long } },
    }))
    s.send(Message.SubmittedEdit()).expectNone()
    assert.strictEqual(s.model.ui.editing?.body, long)
    s.send(Message.SubmittedDraft({ draftKey: "c1" })).expectNone()
    assert.strictEqual(s.model.ui.drafts["c1"], long)
  })

  it.effect("an edit whose call dies with a defect ends in Failed and keeps the text", () =>
    Effect.gen(function* () {
      const dying = { ...NawahClient.defaultValue(), call: () => Effect.die(new Error("payload encode failed")) }
      const result = yield* C.Edit.make({ messageId: "m1", body: "long text" }).effect.pipe(
        Effect.provideService(NawahClient, dying),
      )
      const editing = (m: Model): Model => ({ ...m, ui: { ...m.ui, editing: { messageId: "m1", body: "long text" } } })
      const s = signedIn(AppRoute.Home(), editing).send(Message.SubmittedEdit()).resolve(C.Edit, result)
      assert.deepStrictEqual(s.model.ui.editing, { messageId: "m1", body: "long text" })
      assert.strictEqual(s.model.ui.toast?.text, "Something went wrong")
    }),
  )
})

describe("inbox", () => {
  it("Mark all read with nothing unread calls nothing", () => {
    signedIn(AppRoute.Inbox()).send(Message.ClickedMarkAllRead()).expectNone()
  })
})

describe("approvals after a reload (D12)", () => {
  it("loads approvals that messages point at but the store doesn't have", () => {
    const view = {
      ...roomView("c_bot"),
      conversation: { ...roomView("c_bot").conversation, kind: "bot-chat" as const },
    }
    const m = { id: "m1", conversationId: "c_bot", seq: 1, kind: "approval", ref: "a_old", authorId: "b1" } as never
    const myBot = { bot: { id: "b1" }, status: {} } as never
    const s = signedIn(AppRoute.Conversation({ params: { conversationId: "c_bot" } }), (md) => ({
      ...md,
      store: { ...md.store, bots: [myBot] },
    }))
    s.send(Message.LoadedConversation({ view, messages: [m] })).expectHas(C.LoadApprovals)
    assert.deepStrictEqual(s.pending.find((p) => p.command.name === "LoadApprovals")?.command.args, { ids: ["a_old"] })
  })

  it("doesn't ask for approvals of someone else's Bot (only the owner can read them)", () => {
    const m = { id: "m1", conversationId: "c_room", seq: 1, kind: "approval", ref: "a_x", authorId: "b_other" } as never
    const s = signedIn(AppRoute.Conversation({ params: { conversationId: "c_room" } }))
    s.send(Message.LoadedConversation({ view: roomView("c_room"), messages: [m] }))
    assert.isUndefined(s.pending.find((p) => p.command.name === "LoadApprovals"))
  })
})

describe("My computers link (D16)", () => {
  const link = (code: string) => ({ code, command: `bunx nawah-connector connect x ${code}`, expiresAt: 600_000 })

  it("Copied resets after a while and when the link changes", () => {
    const s = signedIn(AppRoute.Me()).send(Message.CreatedLink({ link: link("A") }))
    s.expectExact(C.ExpireLink).keepPending(C.ExpireLink)
    s.send(Message.Copied()).expectExact(C.ExpireLink, C.ExpireToast, C.ResetCopied)
    assert.isTrue(s.model.ui.copied)
    s.resolve(C.ResetCopied, Message.ResetCopied())
    assert.isFalse(s.model.ui.copied)
    s.keepPending(C.ExpireLink).keepPending(C.ExpireToast)
    s.send(Message.Copied())
    s.keepPending(C.ExpireLink).keepPending(C.ExpireToast).keepPending(C.ResetCopied)
    s.send(Message.CreatedLink({ link: link("B") }))
    assert.isFalse(s.model.ui.copied)
  })

  it("an expired link is marked expired, a newer one isn't", () => {
    const s = signedIn(AppRoute.Me()).send(Message.CreatedLink({ link: link("A") }))
    s.resolve(C.ExpireLink, Message.ExpiredLink({ code: "A" }))
    assert.isTrue(s.model.ui.linkExpired)
    s.send(Message.CreatedLink({ link: link("B") }))
    assert.isFalse(s.model.ui.linkExpired)
    s.resolve(C.ExpireLink, Message.ExpiredLink({ code: "A" }))
    assert.isFalse(s.model.ui.linkExpired, "a stale timer doesn't expire the new link")
  })
})

describe("presence heartbeat (SPEC §8.3)", () => {
  const beat = (s: ReturnType<typeof signedIn>) =>
    s.pending.filter((p) => p.command.name === "Heartbeat").map((p) => p.command.args)

  it("connecting beats right away, and every 25 s tick beats again", () => {
    const s = signedIn().given((m) => ({ ...m, connection: "connecting" }))
    assert.notInclude(s.subscriptions, "heartbeat")
    s.send(Message.Connected()).expectHas(C.Heartbeat)
    assert.deepStrictEqual(beat(s), [{ clientId: "s1", idle: false }])
    assert.include(s.subscriptions, "heartbeat")
    s.resolve(C.Heartbeat, Message.Ignored()).keepPending(C.Bootstrap)
    s.send(Message.TickedHeartbeat()).expectHas(C.Heartbeat)
    assert.deepStrictEqual(beat(s), [{ clientId: "s1", idle: false }])
  })

  it("stops beating when the socket drops or I sign out", () => {
    const s = signedIn().send(Message.Disconnected())
    assert.notInclude(s.subscriptions, "heartbeat")
    assert.notInclude(signedIn().send(Message.SignedOut()).subscriptions, "heartbeat")
  })

  it("goes idle after 10 minutes without input, and back at once on input", () => {
    const s = signedIn()
    for (let i = 0; i < 23; i++) s.send(Message.TickedHeartbeat()).resolve(C.Heartbeat, Message.Ignored())
    s.send(Message.TickedHeartbeat()).expectExact(C.Heartbeat)
    assert.deepStrictEqual(beat(s), [{ clientId: "s1", idle: true }])
    s.resolve(C.Heartbeat, Message.Ignored())
    s.send(Message.Interacted()).expectExact(C.Heartbeat)
    assert.deepStrictEqual(beat(s), [{ clientId: "s1", idle: false }])
    s.resolve(C.Heartbeat, Message.Ignored())
    s.send(Message.Interacted()).expectNone()
  })
})
