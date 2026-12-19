import { DEFAULT_PRIVACY, MAX_BODY } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Story } from "effect/ui/testing"
import { NawahClient } from "@nawah/client"
import { App, routeLoads } from "./App.ts"
import { fitThreadWidth, listOpen, listShownWidth } from "./select.ts"
import * as C from "./commands.ts"
import { Message } from "./messages.ts"
import { initialModel, type Model } from "./model.ts"
import { AppRoute } from "./route.ts"
import { permitted } from "./permissions.testing.ts"

const props = {
  route: AppRoute.Home(),
  sessionId: "s1",
  theme: "system",
  listWidth: 340,
  windowWidth: 1400,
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
    createdAt: 0,
  },
  members: { people: [], bots: [], guests: [], former: [] },
  lastReadSeq: 0,
  receipts: [],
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
    const s = signedIn(AppRoute.Home(), withName)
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

  it("decide, join, stop, room and Bot are guarded too", () => {
    const decide = Message.ClickedDecide({ approvalId: "a1", decision: "allow-once" })
    signedIn().send(decide).expectExact(C.Decide).keepPending(C.Decide).send(decide).expectExact(C.Decide)
    const join = Message.ClickedJoin({ code: "abc" })
    signedIn().send(join).expectExact(C.Join).keepPending(C.Join).send(join).expectExact(C.Join)
    const stop = Message.ClickedStop({ botId: "b1", turnId: "t1" })
    signedIn().send(stop).expectExact(C.StopBot).keepPending(C.StopBot).send(stop).expectExact(C.StopBot)
    const room = (m: Model): Model => ({
      ...m,
      ui: { ...m.ui, sheet: { _tag: "AddRoom", groupId: "g1", name: "dev", sectionId: "", icon: "" } },
    })
    signedIn(AppRoute.Home(), room)
      .send(Message.SubmittedRoom())
      .expectExact(C.CreateRoom)
      .keepPending(C.CreateRoom)
      .send(Message.SubmittedRoom())
      .expectExact(C.CreateRoom)
    const bot = (m: Model): Model => ({
      ...m,
      store: { ...m.store, projects: { k1: [{ id: "pr1" } as never] } },
      ui: {
        ...m.ui,
        bot: { ...m.ui.bot, connectorId: "k1", projectId: "", handle: "atlas", displayName: "Atlas" },
      },
    })
    signedIn(AppRoute.Home(), bot)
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

  it("signing out (after a reload that skipped the welcome) shows the sign-in card, not the story", () => {
    assert.strictEqual(signedIn().model.auth.stage, "welcome")
    assert.strictEqual(signedIn().send(Message.SignedOut()).model.auth.stage, "sign-in")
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

const msg = (over: Record<string, unknown>) =>
  ({
    id: "m1",
    conversationId: "c_bot",
    seq: 1,
    authorId: "p_me",
    kind: "text",
    body: "hi",
    threadRootId: null,
    alsoSentToRoom: false,
    replyTo: null,
    mentions: [],
    reactions: [],
    replyCount: 0,
    lastReplyAt: null,
    botTurnId: null,
    ref: null,
    streaming: false,
    editedAt: null,
    deletedAt: null,
    createdAt: 0,
    ...over,
  }) as never

const botChatView = {
  ...roomView("c_bot"),
  conversation: { ...roomView("c_bot").conversation, kind: "bot-chat" as const, groupId: null, roomId: null },
}
const botRoute = AppRoute.Conversation({ params: { conversationId: "c_bot" } })

describe("Bot chat threads (owner decision: a Bot always answers in a thread)", () => {
  const roots = [
    msg({ id: "m_old", seq: 1, replyCount: 2, lastReplyAt: 500, createdAt: 100 }),
    msg({ id: "m_busy", seq: 3, replyCount: 4, lastReplyAt: 900, createdAt: 200 }),
    msg({ id: "m_new", seq: 6, createdAt: 300 }),
  ]

  // ChangedRoute sets `openLastThread`; start from there.
  const entered = () => signedIn(botRoute, (m) => ({ ...m, ui: { ...m.ui, openLastThread: true } }))

  it("entering a route arms it", () => {
    const s = signedIn().send(Message.ChangedRoute({ route: botRoute }))
    assert.isTrue(s.model.ui.openLastThread)
  })

  it("opening a Bot chat opens its last active thread", () => {
    const s = entered()
    s.send(Message.LoadedConversation({ view: botChatView, messages: roots }))
    assert.strictEqual(s.model.ui.threadRootId, "m_busy")
    assert.deepStrictEqual(s.pending.find((p) => p.command.name === "OpenThread")?.command.args, { rootId: "m_busy" })
  })

  it("with no replies anywhere it opens the newest root; an empty chat opens nothing", () => {
    const fresh = [msg({ id: "a", seq: 1, createdAt: 1 }), msg({ id: "b", seq: 2, createdAt: 2 })]
    const s = entered()
    s.send(Message.LoadedConversation({ view: botChatView, messages: fresh }))
    assert.strictEqual(s.model.ui.threadRootId, "b")
    const e = entered()
    e.send(Message.LoadedConversation({ view: botChatView, messages: [] }))
    assert.isNull(e.model.ui.threadRootId)
  })

  it("a reload after a reconnect doesn't reopen a thread I closed", () => {
    const s = entered()
    s.send(Message.LoadedConversation({ view: botChatView, messages: roots }))
    s.keepPending(C.OpenThread).keepPending(C.MarkRead).keepPending(C.ScrollToUnread).keepPending(C.WaitAcks)
    s.keepPending(C.LoadThreads)
    s.send(Message.ClickedCloseThread())
    s.send(Message.LoadedConversation({ view: botChatView, messages: roots }))
    assert.isNull(s.model.ui.threadRootId)
    assert.strictEqual(s.pending.filter((p) => p.command.name === "OpenThread").length, 1, "only the first open")
  })

  it("a top-level message I send in a Bot chat opens its thread at once", () => {
    const s = signedIn(botRoute, (m) => ({
      ...m,
      store: { ...m.store, conversations: { c_bot: botChatView }, messages: { c_bot: [] } },
    }))
    s.send(Message.Sent({ clientId: "s1-0", message: msg({ id: "m_q" }) }))
    assert.strictEqual(s.model.ui.threadRootId, "m_q")
    assert.deepStrictEqual(s.model.store.threads["m_q"], [], "live replies land before the thread loads")
    s.expectExact(C.OpenThread)
  })

  it("in a single-mode Bot chat my message stays in the flow and opens no thread", () => {
    const single = {
      ...botChatView,
      members: {
        people: [],
        bots: [{ bot: { id: "b_atlas", chatMode: "single" }, status: {} } as never],
        guests: [],
        former: [],
      },
    }
    const s = signedIn(botRoute, (m) => ({
      ...m,
      store: { ...m.store, conversations: { c_bot: single }, messages: { c_bot: [] } },
    }))
    s.send(Message.Sent({ clientId: "s1-0", message: msg({ id: "m_q" }) }))
    assert.isNull(s.model.ui.threadRootId)
    assert.isUndefined(s.pending.find((p) => p.command.name === "OpenThread"))
  })

  it("on a phone too, opening a Bot chat opens its last active thread; back shows the list", () => {
    const s = signedIn(botRoute, (m) => ({ ...m, windowWidth: 390, ui: { ...m.ui, openLastThread: true } }))
    s.send(Message.LoadedConversation({ view: botChatView, messages: roots }))
    assert.strictEqual(s.model.ui.threadRootId, "m_busy")
    assert.isDefined(s.pending.find((p) => p.command.name === "OpenThread"))
    assert.isDefined(
      s.pending.find((p) => p.command.name === "LoadThreads"),
      "the list loads",
    )
  })

  it("New thread in a Bot chat: a phone marks it as starting (its composer shows); a desktop doesn't", () => {
    const at = (windowWidth: number) =>
      signedIn(botRoute, (m) => ({
        ...m,
        windowWidth,
        store: { ...m.store, conversations: { c_bot: botChatView }, messages: { c_bot: roots } },
        ui: { ...m.ui, threadRootId: "m_busy" },
      })).send(Message.ClickedNewThread())
    const phone = at(390)
    assert.isNull(phone.model.ui.threadRootId)
    assert.strictEqual(phone.model.ui.startingThread, "c_bot")
    const desk = at(1280)
    assert.isNull(desk.model.ui.threadRootId)
    assert.isNull(desk.model.ui.startingThread)
  })

  it("in a room, my message that mentions a Bot opens its thread; a plain one doesn't", () => {
    const room = (m: Model): Model => ({
      ...m,
      store: {
        ...m.store,
        bots: [{ bot: { id: "b_atlas", displayName: "Atlas", handle: "atlas" }, status: {} } as never],
        conversations: { c_room: roomView("c_room") },
        messages: { c_room: [] },
      },
    })
    const r = AppRoute.Conversation({ params: { conversationId: "c_room" } })
    const mention = [{ memberId: "b_atlas", start: 0, end: 6 }]
    const s = signedIn(r, room).send(
      Message.Sent({ clientId: "s1-0", message: msg({ id: "m_at", conversationId: "c_room", mentions: mention }) }),
    )
    assert.strictEqual(s.model.ui.threadRootId, "m_at")
    const plain = signedIn(r, room).send(
      Message.Sent({ clientId: "s1-0", message: msg({ id: "m_hi", conversationId: "c_room" }) }),
    )
    assert.isNull(plain.model.ui.threadRootId)
    plain.expectNone()
  })

  it("New thread in a room's Threads list: my next message there opens as a thread; Esc or ✕ cancels", () => {
    const room = (m: Model): Model => ({
      ...m,
      store: { ...m.store, conversations: { c_room: roomView("c_room") }, messages: { c_room: [] } },
    })
    const r = AppRoute.Conversation({ params: { conversationId: "c_room" } })
    const start = () => {
      const panel = { conversationId: "c_room", closed: false, query: "" }
      const s = signedIn(r, (m) => ({ ...room(m), ui: { ...m.ui, threadsPanel: panel } }))
      s.send(Message.ClickedStartThread({ conversationId: "c_room" }))
      s.expectExact(C.FocusComposer).resolve(C.FocusComposer, Message.Ignored())
      assert.isNull(s.model.ui.threadsPanel)
      assert.strictEqual(s.model.ui.startingThread, "c_room")
      return s
    }
    const s = start()
    // A reply in another thread doesn't start it.
    s.send(
      Message.Sent({ clientId: "s1-0", message: msg({ id: "m_r", conversationId: "c_room", threadRootId: "m0" }) }),
    )
    assert.isNull(s.model.ui.threadRootId)
    s.send(Message.Sent({ clientId: "s1-1", message: msg({ id: "m_new", conversationId: "c_room" }) }))
    assert.strictEqual(s.model.ui.threadRootId, "m_new")
    assert.isNull(s.model.ui.startingThread)
    s.expectExact(C.OpenThread).resolve(C.OpenThread, Message.Ignored())
    // The one after it is a plain message again.
    s.send(Message.ClickedCloseThread())
    s.send(Message.Sent({ clientId: "s1-2", message: msg({ id: "m_next", conversationId: "c_room" }) }))
    assert.isNull(s.model.ui.threadRootId)
    assert.isNull(start().send(Message.PressedEscape()).model.ui.startingThread)
    // Leaving the room cancels it; so does my message landing after I left.
    const other = AppRoute.Conversation({ params: { conversationId: "c_other" } })
    assert.isNull(start().send(Message.ChangedRoute({ route: other })).model.ui.startingThread)
    const late = signedIn(other, (m) => ({ ...room(m), ui: { ...m.ui, startingThread: "c_room" } }))
    late.send(Message.Sent({ clientId: "s1-3", message: msg({ id: "m_late", conversationId: "c_room" }) }))
    assert.isNull(late.model.ui.startingThread)
    assert.isNull(late.model.ui.threadRootId)
    assert.isNull(start().send(Message.ClickedCancelStartThread()).model.ui.startingThread)
  })

  it("New thread closes the panel and focuses the main composer", () => {
    const s = signedIn(botRoute, (m) => ({ ...m, ui: { ...m.ui, threadRootId: "m_busy" } }))
    s.send(Message.ClickedNewThread()).expectExact(C.FocusComposer)
    assert.isNull(s.model.ui.threadRootId)
  })

  it("Esc cancels the thread's reply before closing it, then the main one", () => {
    const s = signedIn(botRoute, (m) => ({
      ...m,
      ui: { ...m.ui, threadRootId: "m_busy", replyingTo: { c_bot: "m_a", "t:m_busy": "m_b" } },
    }))
    s.send(Message.PressedEscape())
    assert.deepStrictEqual(s.model.ui.replyingTo, { c_bot: "m_a" })
    assert.strictEqual(s.model.ui.threadRootId, "m_busy")
    s.send(Message.PressedEscape()).send(Message.PressedEscape())
    assert.isNull(s.model.ui.threadRootId)
    assert.deepStrictEqual(s.model.ui.replyingTo, {})
  })

  it("a thread whose approvals I can't see yet loads them (decided cards after a reload)", () => {
    const myBot = { bot: { id: "b1" }, status: {} } as never
    const s = signedIn(botRoute, (m) => ({ ...m, store: { ...m.store, bots: [myBot] } }))
    const card = msg({ id: "m_card", kind: "approval", ref: "a_old", authorId: "b1", threadRootId: "m1" })
    s.send(Message.LoadedThread({ root: msg({}), replies: [card], subscribed: false })).expectExact(C.LoadApprovals)
  })

  it("a loaded thread keeps live replies that arrived while it loaded", () => {
    const live = msg({ id: "m_live", seq: 9, threadRootId: "m1" })
    const s = signedIn(botRoute, (m) => ({ ...m, store: { ...m.store, threads: { m1: [live] } } }))
    s.send(
      Message.LoadedThread({
        root: msg({}),
        replies: [msg({ id: "m_r", seq: 2, threadRootId: "m1" })],
        subscribed: false,
      }),
    )
    assert.deepStrictEqual(
      s.model.store.threads["m1"]?.map((m) => m.id),
      ["m_r", "m_live"],
    )
  })
})

describe("new members (QA: tabs said Someone with a stale count)", () => {
  it("a member joining a Group reloads that Group's open rooms", () => {
    const group = {
      group: { id: "g_1", photoUpdatedAt: null },
      sections: [],
      rooms: [{ room: { id: "r_c_room", conversationId: "c_room" }, unread: false, mentioned: false }],
      members: [],
      me: {},
    } as never
    const s = signedIn(AppRoute.Home(), (m) => ({
      ...m,
      store: { ...m.store, groups: permitted({ g_1: group }), conversations: { c_room: roomView("c_room") } },
    }))
    const member = { groupId: "g_1", memberId: "p_new", role: "member", joinedAt: 1 } as never
    s.send(Message.ReceivedEvent({ event: { _tag: "MemberChanged", member, removed: false } }))
    s.expectExact(C.OpenConversation)
  })
})

describe("a guest Bot's first live reply", () => {
  it("reloads the loaded conversation so its name and photo arrive", () => {
    const s = signedIn(AppRoute.Home(), (m) => ({
      ...m,
      store: { ...m.store, conversations: { c_room: roomView("c_room") } },
    }))
    const message = {
      id: "m_g",
      conversationId: "c_room",
      authorId: "b_guest",
      threadRootId: null,
      mentions: [],
      replyTo: null,
    } as never
    s.send(Message.ReceivedEvent({ event: { _tag: "MessageUpserted", message } }))
    s.expectHas(C.OpenConversation)
  })
})

describe("revoking a computer asks first (QA)", () => {
  it("Revoke opens a confirm sheet; only Confirm revokes", () => {
    const s = signedIn(AppRoute.Me()).send(Message.ClickedRevoke({ connectorId: "k1" }))
    s.expectNone()
    assert.strictEqual(s.model.ui.sheet?._tag, "ConfirmRevoke")
    s.send(Message.ConfirmedRevoke({ connectorId: "k1" })).expectExact(C.Revoke)
    assert.isNull(s.model.ui.sheet)
  })
})

describe("My computers refresh after linking (QA)", () => {
  const link = { code: "A", command: "bunx nawah-connector connect x A", expiresAt: 600_000 }
  const k = (id: string) => ({ id }) as never

  it("polls while a link is shown on Me, and stops once the computer appears", () => {
    const s = signedIn(AppRoute.Me()).send(Message.CreatedLink({ link })).keepPending(C.ExpireLink)
    assert.include(s.subscriptions, "connectors")
    s.send(Message.LoadedMePage({ connectors: [k("k1")], bots: [] }))
    assert.isNull(s.model.ui.link)
    assert.notInclude(s.subscriptions, "connectors")
  })
})

describe("presence after reconnect (QA: brief away after sleep)", () => {
  it("listens for input even while offline, so the first beat after reconnect says active", () => {
    const s = signedIn().send(Message.Disconnected())
    assert.include(s.subscriptions, 'effect/ui/html/document:"pointerup","capture"')
  })
})

const T0 = 1_760_000_000_000
const familyView = (role: "owner" | "admin" | "member", photoUpdatedAt: number | null = null) =>
  ({
    group: { id: "g_1", name: "Family", ownerId: "p_mama", photoUpdatedAt, createdAt: 0 },
    sections: [],
    rooms: [
      {
        room: { id: "r_1", groupId: "g_1", sectionId: null, conversationId: "c_1", name: "general", topic: null },
        unread: false,
        mentioned: false,
      },
    ],
    members: [],
    me: { groupId: "g_1", memberId: "p_ali", role, joinedAt: 0 },
  }) as never
const inFamily =
  (role: "owner" | "admin" | "member", photoUpdatedAt: number | null = null) =>
  (m: Model): Model => ({ ...m, store: { ...m.store, groups: permitted({ g_1: familyView(role, photoUpdatedAt) }) } })
const settingsOpen = (m: Model): Model => ({
  ...m,
  ui: { ...m.ui, sheet: { _tag: "GroupSettings", groupId: "g_1", name: "Family", members: null, error: null } },
})
/** What the server answers after a rename or a new photo. */
const group = { id: "g_1", name: "Home", ownerId: "p_mama", photoUpdatedAt: T0 + 1, createdAt: 0 } as never

describe("deleting rooms and Sections", () => {
  const room = (n: number) => ({
    id: `r_${n}`,
    groupId: "g_1",
    sectionId: null,
    conversationId: `c_${n}`,
    name: `room${n}`,
    topic: null,
    position: n,
  })
  const twoRooms =
    (role: "admin" | "member") =>
    (m: Model): Model => ({
      ...m,
      store: {
        ...m.store,
        groups: permitted({
          g_1: {
            ...(familyView(role) as object),
            rooms: [1, 2].map((n) => ({ room: room(n), unread: false, mentioned: false })),
          } as never,
        }),
      },
    })

  it("the sidebar's Delete section deletes it; a member can't", () => {
    const s = signedIn(AppRoute.Home(), twoRooms("admin"))
    s.send(Message.PickedDeleteSection({ groupId: "g_1", sectionId: "s_1" })).expectExact(
      C.DeleteSection.make({ groupId: "g_1", sectionId: "s_1" }),
    )
    signedIn(AppRoute.Home(), twoRooms("member"))
      .send(Message.PickedDeleteSection({ groupId: "g_1", sectionId: "s_1" }))
      .expectNone()
  })

  it("someone deletes the room I'm in: I land on the Group", () => {
    const s = signedIn(AppRoute.Room({ params: { groupId: "g_1", roomId: "r_2" } }), twoRooms("member"))
    s.send(
      Message.ReceivedEvent({
        event: {
          _tag: "GroupChanged",
          group: (familyView("member") as { group: unknown }).group,
          sections: [],
          rooms: [room(1)],
        } as never,
      }),
    )
    // To the Group, and `groups.get` again: roles and overwrites move my permissions without saying so.
    assert.strictEqual(s.pending.length, 2)
    assert.include(
      s.pending.map((p) => p.command.name),
      "OpenGroup",
    )
  })

  it("a member can't open Delete room", () => {
    const s = signedIn(AppRoute.Home(), twoRooms("member"))
    s.send(Message.ClickedDeleteRoom({ roomId: "r_2" })).expectNone()
    assert.isNull(s.model.ui.sheet)
  })
})

describe("New popup and Escape", () => {
  it("New opens a popup over the current page; Escape closes it before the chat", () => {
    const chat = AppRoute.Conversation({ params: { conversationId: "c_1" } })
    const s = signedIn(chat)
    s.send(Message.ClickedNew({ kind: "bot" }))
      .expectExact(C.LoadMePage)
      .resolve(C.LoadMePage, Message.Ignored())
    assert.isTrue(s.model.ui.newOpen)
    assert.strictEqual(s.model.ui.newKind, "bot")
    assert.strictEqual(s.model.route._tag, "Conversation")
    s.send(Message.PressedEscape()).expectNone()
    assert.isFalse(s.model.ui.newOpen)
  })

  it("Escape with nothing else open leaves the chat; on Home it does nothing", () => {
    const s = signedIn(AppRoute.Conversation({ params: { conversationId: "c_1" } }))
    s.send(Message.PressedEscape())
    assert.strictEqual(s.pending.length, 1)
    signedIn().send(Message.PressedEscape()).expectNone()
  })

  it("Escape closes an open thread first, not the chat", () => {
    const s = signedIn(AppRoute.Conversation({ params: { conversationId: "c_1" } }), (m) => ({
      ...m,
      ui: { ...m.ui, threadRootId: "m_1" },
    }))
    s.send(Message.PressedEscape()).expectNone()
    assert.isNull(s.model.ui.threadRootId)
  })

  it("a new Group closes the popup", () => {
    const s = signedIn(AppRoute.Home(), (m) => ({ ...m, ui: { ...m.ui, newOpen: true } }))
    s.send(Message.OpenedGroup({ groupId: "g_1" }))
    assert.isFalse(s.model.ui.newOpen)
  })
})

describe("New Group (no more group chats)", () => {
  it("creates a Group with the picked people and the first room name", () => {
    const s = signedIn(AppRoute.Home(), (m) => ({
      ...m,
      ui: {
        ...m.ui,
        newKind: "group",
        newGroupName: " Trip ",
        newRoomName: "plans",
        newPicked: [{ person: { id: "p_omar" } } as never],
      },
    }))
    s.send(Message.SubmittedGroup()).expectExact(C.CreateGroup)
    assert.deepStrictEqual(s.pending[0]?.command.args, { name: "Trip", firstRoomName: "plans", memberIds: ["p_omar"] })
  })

  it("an empty first room name falls back to general; picking people in Group mode doesn't open a Chat", () => {
    const s = signedIn(AppRoute.Home(), (m) => ({ ...m, ui: { ...m.ui, newKind: "group", newGroupName: "Trip" } }))
    s.send(Message.ToggledPick({ person: { person: { id: "p_omar" } } as never })).expectNone()
    assert.strictEqual(s.model.ui.newPicked.length, 1)
    s.send(Message.ChangedNewRoomName({ value: "" })).send(Message.SubmittedGroup())
    assert.deepStrictEqual(s.pending[0]?.command.args, {
      name: "Trip",
      firstRoomName: "general",
      memberIds: ["p_omar"],
    })
  })
})

describe("Group settings", () => {
  it("Settings opens the popup with the name and loads members", () => {
    const s = signedIn(AppRoute.Group({ params: { groupId: "g_1" } }), inFamily("admin"))
    s.send(Message.ClickedGroupSettings({ groupId: "g_1" }))
      .expectExact(C.LoadMembers, C.LoadRoles)
      .resolve(C.LoadRoles, Message.LoadedRoles({ groupId: "g_1", roles: [] }))
    assert.deepStrictEqual(s.model.ui.sheet, {
      _tag: "GroupSettings",
      groupId: "g_1",
      name: "Family",
      members: null,
      error: null,
    })
  })

  it("an admin renames; the saved Group updates the store and keeps the popup open", () => {
    const s = signedIn(AppRoute.Group({ params: { groupId: "g_1" } }), (m) => settingsOpen(inFamily("admin")(m)))
    s.send(Message.ChangedGroupName({ value: "  Home " })).send(Message.SubmittedGroupName())
    s.expectExact(C.UpdateGroup)
    assert.deepStrictEqual(s.pending[0]?.command.args, { groupId: "g_1", name: "Home" })
    s.resolve(C.UpdateGroup, Message.SavedGroup({ group }))
    assert.strictEqual(s.model.store.groups["g_1"]?.group.name, "Home")
    assert.strictEqual(s.model.ui.sheet?._tag === "GroupSettings" && s.model.ui.sheet.name, "Home")
  })

  it("a member can't rename or set a photo, and an empty or 81-character name doesn't save", () => {
    const member = signedIn(AppRoute.Group({ params: { groupId: "g_1" } }), (m) => settingsOpen(inFamily("member")(m)))
    member
      .send(Message.ChangedGroupName({ value: "Mine" }))
      .send(Message.SubmittedGroupName())
      .expectNone()
    const file = new File(["x"], "me.png", { type: "image/png" })
    member.send(Message.PickedGroupPhoto({ files: [file] })).expectNone()
    member.send(Message.ClickedRemovePhoto()).expectNone()
    const admin = signedIn(AppRoute.Group({ params: { groupId: "g_1" } }), (m) => settingsOpen(inFamily("admin")(m)))
    admin
      .send(Message.ChangedGroupName({ value: "   " }))
      .send(Message.SubmittedGroupName())
      .expectNone()
    admin
      .send(Message.ChangedGroupName({ value: "x".repeat(81) }))
      .send(Message.SubmittedGroupName())
      .expectNone()
  })

  it("a picked photo goes to SetGroupPhoto; Remove photo sends null", () => {
    const s = signedIn(AppRoute.Group({ params: { groupId: "g_1" } }), (m) => settingsOpen(inFamily("owner", T0)(m)))
    const file = new File(["x"], "me.png", { type: "image/png" })
    s.send(Message.PickedGroupPhoto({ files: [file] })).expectExact(C.SetGroupPhoto)
    const fileArg = () =>
      (s.pending.find((p) => p.command.name === "SetGroupPhoto")!.command.args as { file: File | null }).file
    assert.strictEqual(fileArg(), file)
    s.resolve(C.SetGroupPhoto, Message.SavedGroup({ group }))
      .expectExact(C.LoadPhoto)
      .resolve(C.LoadPhoto, Message.LoadedPhoto({ key: `g_1:${T0 + 1}`, url: "blob:2" }))
    s.send(Message.ClickedRemovePhoto()).expectExact(C.SetGroupPhoto)
    assert.isNull(fileArg())
  })

  it("a photo save's reply keeps a name edit that isn't saved yet (T10)", () => {
    const s = signedIn(AppRoute.Group({ params: { groupId: "g_1" } }), (m) => settingsOpen(inFamily("owner")(m)))
    s.send(Message.ChangedGroupName({ value: "Draft name" }))
    s.send(Message.PickedGroupPhoto({ files: [new File(["x"], "a.png")] })).expectExact(C.SetGroupPhoto)
    s.resolve(C.SetGroupPhoto, Message.SavedGroup({ group })).keepPending(C.LoadPhoto)
    assert.strictEqual(s.model.ui.sheet?._tag === "GroupSettings" && s.model.ui.sheet.name, "Draft name")
  })

  it("a server error (no bucket) shows inline in the popup, not as a toast", () => {
    const s = signedIn(AppRoute.Group({ params: { groupId: "g_1" } }), (m) => settingsOpen(inFamily("owner")(m)))
    s.send(Message.PickedGroupPhoto({ files: [new File(["x"], "a.png")] }))
    s.resolve(C.SetGroupPhoto, Message.FailedGroupSettings({ reason: "Group photos need a bucket (S3_*)" }))
    assert.strictEqual(
      s.model.ui.sheet?._tag === "GroupSettings" && s.model.ui.sheet.error,
      "Group photos need a bucket (S3_*)",
    )
    assert.isNull(s.model.ui.toast)
  })

  it("a Group with a photo loads it once per photoUpdatedAt, and a new photo loads again", () => {
    const s = signedIn(AppRoute.Home())
    const args = () => s.pending.filter((p) => p.command.name === "LoadPhoto").map((p) => p.command.args)
    s.send(Message.LoadedGroup({ view: familyView("owner", T0) })).expectExact(C.LoadPhoto)
    assert.deepStrictEqual(args(), [{ id: "g_1", group: true, key: `g_1:${T0}` }])
    s.resolve(C.LoadPhoto, Message.LoadedPhoto({ key: `g_1:${T0}`, url: "blob:1" }))
    assert.strictEqual(s.model.ui.photos[`g_1:${T0}`], "blob:1")
    s.send(Message.LoadedGroup({ view: familyView("owner", T0) })).expectNone()
    s.send(Message.SavedGroup({ group })).expectExact(C.LoadPhoto).keepPending(C.LoadPhoto)
    assert.deepStrictEqual(args(), [{ id: "g_1", group: true, key: `g_1:${T0 + 1}` }])
  })

  it("my photo and my Bots' photos load once through accounts.photo", () => {
    const me = {
      person: { id: "p_ali", handle: "ali", displayName: "Ali", avatarColor: "#000", photoUpdatedAt: T0, createdAt: 0 },
      status: { presence: "online", dnd: false, custom: null },
    } as never
    const bot = { bot: { id: "b_atlas", displayName: "Atlas", photoUpdatedAt: T0 }, status: { state: "idle" } } as never
    const s = signedIn(AppRoute.Me(), (m) => ({ ...m, store: { ...m.store, me } }))
    const args = () => s.pending.filter((p) => p.command.name === "LoadPhoto").map((p) => p.command.args)
    s.send(Message.LoadedMePage({ connectors: [], bots: [bot] })).expectExact(C.LoadPhoto, C.LoadPhoto)
    assert.deepStrictEqual(args(), [
      { id: "p_ali", group: false, key: `p_ali:${T0}` },
      { id: "b_atlas", group: false, key: `b_atlas:${T0}` },
    ])
    s.resolve(C.LoadPhoto, Message.LoadedPhoto({ key: `p_ali:${T0}`, url: "blob:me" }))
    s.resolve(C.LoadPhoto, Message.LoadedPhoto({ key: `b_atlas:${T0}`, url: "blob:atlas" }))
    s.send(Message.LoadedMePage({ connectors: [], bots: [bot] })).expectNone()
  })

  it("Group settings loads the photos of members no open room names", () => {
    const s = signedIn(AppRoute.Group({ params: { groupId: "g_1" } }), inFamily("admin"))
    s.send(Message.ClickedGroupSettings({ groupId: "g_1" }))
      .resolve(C.LoadRoles, Message.LoadedRoles({ groupId: "g_1", roles: [] }))
      .resolve(
        C.LoadMembers,
        Message.LoadedMembers({
          groupId: "g_1",
          members: {
            people: [{ person: { id: "p_sara", displayName: "Sara", photoUpdatedAt: T0 }, status: {} }],
            bots: [],
          } as never,
        }),
      )
    s.expectExact(C.LoadPhoto).keepPending(C.LoadPhoto)
    assert.deepStrictEqual(s.pending[0]?.command.args, { id: "p_sara", group: false, key: `p_sara:${T0}` })
  })

  it("a saved Bot photo replaces the Bot in my Bots and in chat rows, then loads", () => {
    const atlas = { id: "b_atlas", displayName: "Atlas", photoUpdatedAt: null }
    const row = {
      type: "conversation",
      conversation: { id: "c_bot", kind: "bot-chat" },
      members: { people: [], bots: [{ bot: atlas, status: { state: "idle" } }], guests: [], former: [] },
    } as never
    const s = signedIn(AppRoute.Me(), (m) => ({
      ...m,
      store: { ...m.store, home: [row], bots: [{ bot: atlas, status: { state: "idle" } }] as never },
    }))
    const saved = { ...atlas, photoUpdatedAt: T0 } as never
    s.send(Message.SavedBotPhoto({ bot: saved }))
      .expectExact(C.LoadPhoto)
      .keepPending(C.LoadPhoto)
    const home = s.model.store.home[0]
    assert.strictEqual(home?.type === "conversation" && home.members.bots[0]?.bot.photoUpdatedAt, T0)
    assert.strictEqual(s.model.store.bots[0]?.bot.photoUpdatedAt, T0)
  })
})

describe("thread panel width", () => {
  // The main pane keeps 360 px: at 1400 px with a 340 px list, the thread gets at most 1400 − 340 − 360 = 700.
  it("dragging the left edge resizes it, clamped to 320 px and the space the main pane keeps, and saves on release", () => {
    const s = signedIn()
    assert.strictEqual(s.model.ui.threadWidth, 380)
    s.send(Message.StartedThreadDrag({ x: 1000 }))
    s.send(Message.DraggedThreadEdge({ x: 900 }))
    assert.strictEqual(s.model.ui.threadWidth, 480)
    s.send(Message.DraggedThreadEdge({ x: 100 }))
    assert.strictEqual(s.model.ui.threadWidth, 700)
    s.send(Message.DraggedThreadEdge({ x: 1300 }))
    assert.strictEqual(s.model.ui.threadWidth, 320)
    s.send(Message.EndedThreadDrag())
    assert.isNull(s.model.ui.threadDrag)
    s.expectExact(C.SaveThreadWidth.make({ width: 320 }))
  })

  const room = (n: number) => ({
    room: { id: `r_${n}`, groupId: "g_1", sectionId: null, conversationId: `c_${n}`, name: `r${n}`, topic: null },
    unread: false,
    mentioned: false,
  })

  it("beside the rooms sidebar the cap is smaller, for the drag and the keyboard nudge alike (T7)", () => {
    // 1268 − 340 list − 280 rooms − 360 main = 288, under the 320 floor.
    const s = Story.start(App, { ...props, windowWidth: 1268 }).given({
      ...initialModel({ ...props, windowWidth: 1268 }),
      boot: "signed-in",
      connection: "online",
      route: AppRoute.Room({ params: { groupId: "g_1", roomId: "r_1" } }),
      store: {
        ...initialModel(props).store,
        groups: permitted({ g_1: { ...(familyView("member") as object), rooms: [room(1), room(2)] } as never }),
      },
    })
    // At the cap a nudge moves nothing and saves nothing; the panel shows 320.
    s.send(Message.NudgedThreadEdge({ by: 20 })).expectNone()
    assert.strictEqual(fitThreadWidth(s.model, s.model.ui.threadWidth), 320)
    s.send(Message.StartedThreadDrag({ x: 900 })).send(Message.DraggedThreadEdge({ x: 0 }))
    assert.strictEqual(s.model.ui.threadWidth, 320)
  })

  it("keeps the remembered width and only shows it clamped to the window, so widening brings it back (T7)", () => {
    assert.strictEqual(Story.start(App, { ...props, threadWidth: 520 }).model.ui.threadWidth, 520)
    // 1280 − 340 − 360 = 580 shown; the chosen 900 is kept.
    const s = Story.start(App, { ...props, windowWidth: 1280, threadWidth: 900 })
    assert.strictEqual(s.model.ui.threadWidth, 900)
    assert.strictEqual(fitThreadWidth(s.model, s.model.ui.threadWidth), 580)
    s.expectExact(C.Restore).keepPending(C.Restore)
    s.send(Message.ResizedWindow({ width: 1000 }))
    assert.strictEqual(fitThreadWidth(s.model, s.model.ui.threadWidth), 320)
    s.send(Message.ResizedWindow({ width: 1600 }))
    assert.strictEqual(fitThreadWidth(s.model, s.model.ui.threadWidth), 900)
  })

  it("a nudge or drag starts from the width shown, not a wider remembered one (T7)", () => {
    // Remembered 600, but beside the rooms sidebar at 1304 only 324 fits (1304 − 340 − 280 − 360).
    const s = Story.start(App, { ...props, windowWidth: 1304, threadWidth: 600 }).given({
      ...initialModel({ ...props, windowWidth: 1304, threadWidth: 600 }),
      boot: "signed-in",
      connection: "online",
      route: AppRoute.Room({ params: { groupId: "g_1", roomId: "r_1" } }),
      store: {
        ...initialModel(props).store,
        groups: permitted({ g_1: { ...(familyView("member") as object), rooms: [room(1), room(2)] } as never }),
      },
    })
    s.send(Message.NudgedThreadEdge({ by: -4 }))
    assert.strictEqual(s.model.ui.threadWidth, 320)
    s.expectExact(C.SaveThreadWidth.make({ width: 320 })).resolve(C.SaveThreadWidth, Message.Ignored())
    // Growing past the cap moves nothing, so the remembered width isn't overwritten.
    const t = Story.start(App, { ...props, windowWidth: 1280, threadWidth: 900 })
    t.expectExact(C.Restore).keepPending(C.Restore)
    t.send(Message.NudgedThreadEdge({ by: 20 }))
    assert.strictEqual(t.model.ui.threadWidth, 900)
  })
})

const me = {
  person: { id: "p_me", handle: "me", displayName: "Me", avatarColor: "#000", photoUpdatedAt: null, createdAt: 0 },
} as never
const withMe = (m: Model): Model => ({ ...m, store: { ...m.store, me } })
const chatView = (id: string, lastReadSeq = 0) => ({
  ...roomView(id),
  conversation: { ...roomView(id).conversation, kind: "chat" as const, groupId: null, roomId: null },
  lastReadSeq,
})
const chatRow = (id: string, seq: number, unread: boolean) =>
  ({
    type: "conversation",
    conversation: chatView(id).conversation,
    members: { people: [], bots: [], guests: [], former: [] },
    lastMessage: msg({ id: `last_${id}`, conversationId: id, seq, createdAt: seq }),
    unread,
    mentioned: false,
  }) as never
const names = (s: { pending: ReadonlyArray<{ command: { name: string } }> }, name: string) =>
  s.pending.filter((p) => p.command.name === name)

describe("preload and delivered (WhatsApp-style)", () => {
  const boot = (home: ReadonlyArray<never>) =>
    Message.Bootstrapped({
      me,
      home,
      approvals: [],
      inbox: [],
      bots: [],
      connectors: [],
      privacy: DEFAULT_PRIVACY,
      blocked: [],
    })
  const args = (s: { pending: ReadonlyArray<{ command: { name: string } }> }, name: string) =>
    names(s, name).map((p) => (p.command as never as { args: { conversationId: string } }).args.conversationId)

  it("after bootstrap: one markAllDelivered, and silent preloads four at a time, nothing marked read", () => {
    const s = signedIn(AppRoute.Home(), withMe)
    s.send(boot([chatRow("c_a", 9, true), ...[8, 7, 6, 5, 4].map((n) => chatRow(`c_${n}`, n, false))]))
    s.expectHas(C.MarkAllDelivered)
    assert.lengthOf(names(s, "MarkAllDelivered"), 1)
    assert.lengthOf(names(s, "MarkDelivered"), 0)
    assert.lengthOf(names(s, "OpenConversation"), 0)
    assert.deepStrictEqual(args(s, "Preload"), ["c_a", "c_8", "c_7", "c_6"])
    // A failed preload says nothing and starts the next one.
    s.resolve(C.Preload, Message.Preloaded({ loaded: null }))
    assert.isNull(s.model.ui.toast)
    assert.deepStrictEqual(args(s, "Preload"), ["c_8", "c_7", "c_6", "c_5"])
    const list = [msg({ id: "a1", conversationId: "c_8", seq: 8, authorId: "p_sara" })]
    s.resolve(C.Preload, Message.Preloaded({ loaded: { view: chatView("c_8", 2), messages: list } }))
    assert.deepStrictEqual(args(s, "Preload"), ["c_7", "c_6", "c_5", "c_4"])
    // Not open: no read mark, no scroll, no redirect; only its delivered mark joins the batch.
    s.expectHas(C.WaitAcks)
    assert.lengthOf(names(s, "MarkRead"), 0)
    assert.lengthOf(names(s, "ScrollToUnread"), 0)
    assert.strictEqual(s.model.store.conversations["c_8"]?.lastReadSeq, 2)
    assert.strictEqual(s.model.store.messages["c_8"]?.length, 1)
    assert.isNull(s.model.ui.unread)
    assert.strictEqual(s.model.route._tag, "Home")
  })

  it("300 unread chats preload 20, not 600 calls; a reconnect preloads loaded ones again", () => {
    const s = signedIn(AppRoute.Home(), withMe)
    const home = Array.from({ length: 300 }, (_, i) => chatRow(`c${i}`, 1000 - i, true))
    s.send(boot(home))
    assert.lengthOf(names(s, "Preload"), 4)
    assert.lengthOf(s.model.ui.preloads, 16)
    for (let i = 0; i < 20; i++) s.resolve(C.Preload, Message.Preloaded({ loaded: null }))
    assert.lengthOf(names(s, "Preload"), 0)
    s.keepPending(C.MarkAllDelivered)
    const t = signedIn(AppRoute.Home(), (m) => ({
      ...withMe(m),
      store: { ...withMe(m).store, messages: { c_a: [msg({ id: "x", conversationId: "c_a" })] } },
    }))
    t.send(boot([chatRow("c_a", 9, false)]))
    assert.deepStrictEqual(args(t, "Preload"), ["c_a"])
  })

  it("live messages from others batch into one markDelivered call, highest seq per conversation", () => {
    const s = signedIn(AppRoute.Home(), withMe)
    const live = (id: string, conversationId: string, seq: number, authorId = "p_sara") =>
      Message.ReceivedEvent({
        event: { _tag: "MessageUpserted", message: msg({ id, conversationId, seq, authorId }) },
      })
    s.send(live("x1", "c1", 1))
      .expectExact(C.WaitAcks)
      .keepPending(C.WaitAcks)
    s.send(live("x2", "c1", 2))
      .send(live("x3", "c2", 7))
      .send(live("x4", "c2", 8, "p_me"))
    assert.lengthOf(names(s, "WaitAcks"), 1, "one wait for the whole burst")
    s.resolve(C.WaitAcks, Message.ElapsedAcks()).expectExact(C.MarkDelivered)
    assert.deepStrictEqual((names(s, "MarkDelivered")[0]!.command as never as { args: unknown }).args, {
      marks: [
        { conversationId: "c1", seq: 2 },
        { conversationId: "c2", seq: 7 },
      ],
    })
    assert.deepStrictEqual(s.model.ui.acks, [])
  })
})

describe("open at the first unread", () => {
  const route = AppRoute.Conversation({ params: { conversationId: "c1" } })
  const list = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) =>
      msg({ id: `m${from + i}`, conversationId: "c1", seq: from + i, authorId: "p_sara" }),
    )
  const preloaded = (lastReadSeq: number, messages: ReadonlyArray<never>) => (m: Model) => ({
    ...withMe(m),
    store: { ...withMe(m).store, conversations: { c1: chatView("c1", lastReadSeq) }, messages: { c1: messages } },
  })

  it("keeps the read mark from before opening, marks read and scrolls to the divider once", () => {
    const s = signedIn(AppRoute.Home(), preloaded(2, list(1, 5)))
    s.send(Message.ChangedRoute({ route })).expectHas(C.ScrollToUnread)
    assert.strictEqual(s.model.ui.unread?.seq, 2)
    assert.strictEqual(s.model.store.conversations["c1"]?.lastReadSeq, 5, "the store's mark moved")
    s.keepPending(C.MarkRead).keepPending(C.ScrollToUnread).keepPending(C.OpenConversation)
    // The route refetch doesn't recapture or scroll again.
    s.send(Message.LoadedConversation({ view: chatView("c1", 5), messages: list(1, 5) }))
    assert.strictEqual(s.model.ui.unread?.seq, 2)
    assert.lengthOf(names(s, "ScrollToUnread"), 1)
  })

  it("loads older pages until the first unread is in, at most 3", () => {
    const s = signedIn(AppRoute.Home(), preloaded(10, list(500, 599)))
    s.send(Message.ChangedRoute({ route })).expectHas(C.LoadOlder)
    assert.deepStrictEqual((names(s, "LoadOlder")[0]!.command as never as { args: unknown }).args, {
      conversationId: "c1",
      beforeSeq: 500,
    })
    s.keepPending(C.MarkRead).keepPending(C.OpenConversation)
    s.resolve(C.LoadOlder, Message.LoadedOlder({ conversationId: "c1", messages: list(400, 499) })).expectHas(
      C.LoadOlder,
    )
    s.resolve(C.LoadOlder, Message.LoadedOlder({ conversationId: "c1", messages: list(300, 399) })).expectHas(
      C.LoadOlder,
    )
    s.resolve(C.LoadOlder, Message.LoadedOlder({ conversationId: "c1", messages: list(200, 299) }))
    s.expectHas(C.ScrollToUnread)
    assert.lengthOf(names(s, "LoadOlder"), 0, "capped at 3 pages")
    assert.strictEqual(s.model.store.messages["c1"]?.[0]?.seq, 200)
    assert.strictEqual(s.model.ui.unread?.pages, 3)
  })

  it("messages missed while offline count as new when the open conversation reloads", () => {
    const s = signedIn(AppRoute.Home(), preloaded(2, list(1, 5)))
    s.send(Message.ChangedRoute({ route }))
    assert.strictEqual(s.model.ui.unread?.until, 5)
    s.keepPending(C.MarkRead).keepPending(C.ScrollToUnread).keepPending(C.OpenConversation)
    s.send(Message.LoadedConversation({ view: chatView("c1", 5), messages: list(1, 8) }))
    assert.strictEqual(s.model.ui.unread?.until, 8)
    assert.strictEqual(s.model.ui.unread?.seq, 2)
  })

  it("with nothing unread it neither loads older nor scrolls; leaving clears the mark", () => {
    const s = signedIn(AppRoute.Home(), preloaded(5, list(1, 5)))
    s.send(Message.ChangedRoute({ route })).expectExact(C.OpenConversation)
    assert.strictEqual(s.model.ui.unread?.seq, 5)
    s.keepPending(C.OpenConversation).send(Message.ChangedRoute({ route: AppRoute.Home() }))
    assert.isNull(s.model.ui.unread)
  })
})

describe("chat context menu", () => {
  const home = (m: Model): Model => ({
    ...withMe(m),
    store: {
      ...withMe(m).store,
      home: [chatRow("c_a", 9, true), chatRow("c_b", 4, true)],
      conversations: { c_a: chatView("c_a", 3) },
    },
  })

  it("Mark as read clears only that row and reads to the end on the server", () => {
    const s = signedIn(AppRoute.Home(), home)
    s.send(Message.OpenedRowMenu({ id: "c_a" }))
    assert.strictEqual(s.model.ui.rowMenu, "c_a")
    s.send(Message.ClickedMarkRead({ conversationId: "c_a" })).expectExact(
      C.MarkRead.make({ conversationId: "c_a", seq: 2_147_483_647 }),
    )
    const unread = s.model.store.home.map((r) => (r as { unread: boolean }).unread)
    assert.deepStrictEqual(unread, [false, true])
    // Locally only up to what this client has seen, so later messages still count as new.
    assert.strictEqual(s.model.store.conversations["c_a"]?.lastReadSeq, 9)
    s.resolve(C.MarkRead, Message.Ignored()).send(Message.ClosedRowMenu())
    assert.isNull(s.model.ui.rowMenu)
  })
})

describe("member context menu", () => {
  const room =
    (draft: string) =>
    (m: Model): Model => ({
      ...withMe(m),
      store: { ...withMe(m).store, conversations: { c_a: chatView("c_a", 3) } },
      ui: { ...m.ui, drafts: { c_a: draft }, rowMenu: "member:p_b", membersPeek: true },
    })

  it("Mention adds @handle to the open draft with a space before it, closes the menu and focuses the composer", () => {
    const s = signedIn(AppRoute.Conversation({ params: { conversationId: "c_a" } }), room("hi"))
    s.send(Message.ClickedMentionMember({ handle: "saeed" })).expectExact(C.FocusComposer.make({ pane: "main" }))
    assert.strictEqual(s.model.ui.drafts["c_a"], "hi @saeed ")
    assert.isNull(s.model.ui.rowMenu)
    assert.isFalse(s.model.ui.membersPeek)
  })

  it("Mention into an empty draft has no leading space", () => {
    const s = signedIn(AppRoute.Conversation({ params: { conversationId: "c_a" } }), room(""))
    s.send(Message.ClickedMentionMember({ handle: "saeed" })).expectExact(C.FocusComposer.make({ pane: "main" }))
    assert.strictEqual(s.model.ui.drafts["c_a"], "@saeed ")
  })

  it("Mention with no open conversation changes nothing", () => {
    const s = signedIn(AppRoute.Home(), withMe)
    s.send(Message.ClickedMentionMember({ handle: "saeed" })).expectNone()
    assert.isUndefined(s.model.ui.drafts["c_a"])
  })
})

describe("removing a member", () => {
  const people = ["p_me", "p_bob", "p_adm", "p_own"].map((id) => ({
    person: { id, handle: id.slice(2), displayName: id, avatarColor: "#000", photoUpdatedAt: null, createdAt: 0 },
    status: { presence: "online", dnd: false, custom: null },
  }))
  const inRoom =
    (myRole: "owner" | "admin" | "member") =>
    (m: Model): Model => {
      return {
        ...withMe(m),
        store: {
          ...withMe(m).store,
          // Roles decide now: the owner is `ownerId`, admins hold the Admin role (position 1).
          groups: permitted({
            g_1: {
              ...(familyView(myRole) as object),
              group: {
                ...(familyView(myRole) as { group: object }).group,
                ownerId: myRole === "owner" ? "p_me" : "p_own",
              },
              members: [
                {
                  groupId: "g_1",
                  memberId: "p_me",
                  role: myRole,
                  joinedAt: 0,
                  roleIds: myRole === "admin" ? ["ro_admin"] : [],
                },
                { groupId: "g_1", memberId: "p_bob", role: "member", joinedAt: 0, roleIds: [] },
                { groupId: "g_1", memberId: "p_adm", role: "admin", joinedAt: 0, roleIds: ["ro_admin"] },
                { groupId: "g_1", memberId: "p_own", role: "owner", joinedAt: 0, roleIds: [] },
              ],
              me: {
                groupId: "g_1",
                memberId: "p_me",
                role: myRole,
                joinedAt: 0,
                roleIds: myRole === "admin" ? ["ro_admin"] : [],
              },
            } as never,
          }),
          roles: {
            g_1: [
              {
                id: "ro_every",
                groupId: "g_1",
                name: "@everyone",
                color: null,
                position: 0,
                permissions: [],
                mentionable: false,
                hoist: false,
                everyone: true,
              },
              {
                id: "ro_admin",
                groupId: "g_1",
                name: "Admin",
                color: null,
                position: 1,
                permissions: ["Administrator"],
                mentionable: false,
                hoist: false,
                everyone: false,
              },
            ] as never,
          },
          conversations: {
            c_room: { ...roomView("c_room"), members: { people, bots: [], guests: [], former: [] } } as never,
          },
        },
      }
    }
  const at = (role: "owner" | "admin" | "member") =>
    signedIn(AppRoute.Conversation({ params: { conversationId: "c_room" } }), inRoom(role))

  it("the owner removes a member after a confirm; the dialog closes when the server says done", () => {
    const s = at("owner").send(Message.ClickedRemoveMember({ memberId: "p_bob" }))
    s.expectNone()
    assert.deepInclude(s.model.ui.sheet as object, { _tag: "RemoveMember", memberId: "p_bob" })
    s.send(Message.ConfirmedRemoveMember()).expectExact(C.RemoveMember.make({ groupId: "g_1", memberId: "p_bob" }))
    s.resolve(C.RemoveMember, Message.RemovedMember())
    assert.isNull(s.model.ui.sheet)
  })

  it("the owner can remove an admin", () => {
    const s = at("owner").send(Message.ClickedRemoveMember({ memberId: "p_adm" }))
    assert.strictEqual(s.model.ui.sheet?._tag, "RemoveMember")
  })

  it("is refused for a plain member, the owner as target, an admin removing an admin, and myself", () => {
    for (const [role, target] of [
      ["member", "p_bob"],
      ["admin", "p_own"],
      ["admin", "p_adm"],
      ["owner", "p_me"],
    ] as const) {
      const s = at(role).send(Message.ClickedRemoveMember({ memberId: target }))
      s.expectNone()
      assert.isNull(s.model.ui.sheet, `${role} removing ${target}`)
    }
  })

  it("an admin removes a plain member", () => {
    const s = at("admin").send(Message.ClickedRemoveMember({ memberId: "p_bob" }))
    assert.strictEqual(s.model.ui.sheet?._tag, "RemoveMember")
  })
})

describe("phone back swipe", () => {
  it("closes an open thread first, without navigating", () => {
    const s = signedIn(AppRoute.Conversation({ params: { conversationId: "c1" } }), (m) => ({
      ...withMe(m),
      ui: { ...m.ui, threadRootId: "r1" },
    }))
    s.send(Message.SwipedBack()).expectNone()
    assert.isNull(s.model.ui.threadRootId)
  })

  // Navigation is a router command (checked in the browser); here: the top of the stack stays put.
  it("does nothing at the top of the stack", () => {
    const s = signedIn(AppRoute.Home(), withMe)
    s.send(Message.SwipedBack()).expectNone()
    assert.strictEqual(s.model.route._tag, "Home")
  })
})

describe("Read by", () => {
  const route = AppRoute.Conversation({ params: { conversationId: "c1" } })
  const opened = (m: Model) => ({
    ...withMe(m),
    store: {
      ...withMe(m).store,
      conversations: { c1: chatView("c1", 2) },
      messages: {
        c1: [
          msg({ id: "mine", conversationId: "c1" }),
          msg({ id: "theirs", conversationId: "c1", seq: 2, authorId: "p_sara" }),
        ],
      },
    },
  })

  it("opening my message's menu loads who has it; someone else's doesn't", () => {
    const s = signedIn(route, opened)
    s.send(Message.OpenedMessageMenu({ messageId: "mine" })).expectExact(C.LoadReadBy)
    assert.strictEqual(s.model.ui.menuFor, "mine")
    const receipts = [{ memberId: "p_sara", state: "read", deliveredAt: 1, readAt: 2 }] as never
    s.resolve(C.LoadReadBy, Message.LoadedReadBy({ messageId: "mine", receipts }))
    assert.deepStrictEqual(s.model.ui.readBy?.list, receipts)
    s.send(Message.ToggledReadBy())
    assert.isTrue(s.model.ui.readBy?.open)
    s.send(Message.OpenedMessageMenu({ messageId: "mine" })).expectNone()
    s.send(Message.OpenedMessageMenu({ messageId: "theirs" })).expectNone()
    assert.isNull(s.model.ui.readBy)
  })
})

describe("the chat list toggle", () => {
  const chat = AppRoute.Conversation({ params: { conversationId: "c_1" } })

  it("is open by default on every page, at its full width", () => {
    for (const route of [chat, AppRoute.Settings(), AppRoute.Home()]) {
      assert.isTrue(listOpen(signedIn(route).model))
      assert.strictEqual(listShownWidth(signedIn(route).model), 340)
    }
  })

  it("closing takes it away entirely (no rail) and is remembered; ⌘B opens it again", () => {
    const s = signedIn(chat).send(Message.ToggledListPinned())
    assert.isFalse(listOpen(s.model))
    assert.strictEqual(listShownWidth(s.model), 0)
    s.expectExact(C.SaveListPinned.make({ pinned: false })).resolve(C.SaveListPinned, Message.Ignored())
    s.send(Message.ToggledListPinned())
    assert.isTrue(listOpen(s.model))
    assert.strictEqual(listShownWidth(s.model), 340)
    s.expectExact(C.SaveListPinned.make({ pinned: true })).resolve(C.SaveListPinned, Message.Ignored())
  })

  it("always shows on a phone, where the list is its own screen", () => {
    assert.isTrue(listOpen(signedIn(chat, (m) => ({ ...m, mobile: true, ui: { ...m.ui, listPinned: false } })).model))
  })

  it("closed, it gives all its room to the thread panel", () => {
    // 1000 − 0 list − 360 main = 640.
    const s = signedIn(chat, (m) => ({ ...m, windowWidth: 1000, ui: { ...m.ui, listPinned: false } }))
    assert.strictEqual(fitThreadWidth(s.model, 900), 640)
  })
})

describe("the emoji panel", () => {
  it("closes when I go to another chat or thread, so Escape isn't spent on a hidden panel", () => {
    const opened = () => signedIn().send(Message.ToggledEmoji({ key: "c1" }))
    const nav = opened().send(Message.Navigated())
    assert.isNull(nav.model.ui.emoji)
    const thread = opened()
    thread.send(Message.ClickedOpenThread({ rootId: "m1" }))
    thread.keepPending(C.OpenThread)
    assert.isNull(thread.model.ui.emoji)
    const closed = opened().send(Message.ClickedCloseThread())
    assert.isNull(closed.model.ui.emoji)
  })
})

describe("room and section editors", () => {
  const withGroup = (role: "owner" | "admin" | "member") => (m: Model) => ({
    ...m,
    store: {
      ...m.store,
      groups: permitted({
        g1: {
          group: { id: "g1", name: "Team", ownerId: "p_o", photoUpdatedAt: null, createdAt: 0 },
          sections: [{ id: "s1", groupId: "g1", name: "Crew", position: 1 }],
          rooms: [
            {
              room: {
                id: "r1",
                groupId: "g1",
                sectionId: null,
                conversationId: "c1",
                name: "general",
                topic: null,
                icon: null,
                position: 1,
                kind: "chat",
              },
              unread: false,
              mentioned: false,
            },
          ],
          members: [],
          me: { groupId: "g1", memberId: "p_me", role, joinedAt: 0 },
        } as never,
      }),
    },
  })

  it("deny: a member can't open them, even by message", () => {
    const s = signedIn(AppRoute.Home(), withGroup("member"))
    s.send(Message.ClickedRoomSettings({ roomId: "r1" }))
    assert.isNull(s.model.ui.sheet)
    s.send(Message.ClickedSectionSettings({ groupId: "g1", sectionId: "s1" }))
    assert.isNull(s.model.ui.sheet)
  })

  it("saving a room moves it only when its section changed; an empty name is refused", () => {
    const s = signedIn(AppRoute.Home(), withGroup("admin"))
    s.send(Message.ClickedRoomSettings({ roomId: "r1" }))
    s.send(Message.ChangedRoomSetting({ field: "icon", value: "💬" }))
    const save = { groupId: "g1", roomId: "r1", name: "general", topic: null, icon: "💬" }
    s.send(Message.SubmittedRoomSettings()).expectExact(C.SaveRoom.make({ ...save, move: null }))
    s.resolve(C.SaveRoom, Message.Ignored())
    const moved = signedIn(AppRoute.Home(), withGroup("admin"))
    moved.send(Message.ClickedRoomSettings({ roomId: "r1" }))
    moved.send(Message.ChangedRoomSetting({ field: "icon", value: "💬" }))
    moved.send(Message.ChangedRoomSetting({ field: "sectionId", value: "s1" }))
    moved
      .send(Message.SubmittedRoomSettings())
      .expectExact(C.SaveRoom.make({ ...save, move: { sectionId: "s1", position: 1 } }))
      .resolve(C.SaveRoom, Message.Ignored())
    moved.send(Message.ChangedRoomSetting({ field: "name", value: "" }))
    moved.send(Message.SubmittedRoomSettings()).expectExact()
  })

  it("opened outside Group settings, Back and a save close the editor; opened from it, both return there", () => {
    // Read through a function, so TypeScript doesn't keep the sheet narrowed after an assert.
    const fromGroup = (x: { readonly model: { readonly ui: { readonly sheet: unknown } } }) =>
      (x.model.ui.sheet as { fromGroup?: boolean } | null)?.fromGroup
    const s = signedIn(AppRoute.Home(), withGroup("admin"))
    s.send(Message.ClickedRoomSettings({ roomId: "r1" }))
    assert.isFalse(fromGroup(s))
    s.send(Message.SubmittedRoomSettings()).expectExact(C.SaveRoom)
    s.resolve(C.SaveRoom, Message.SavedGroupLayout({ groupId: "g1", busy: "save-room" })).expectExact()
    assert.isNull(s.model.ui.sheet)
    s.send(Message.ClickedSectionSettings({ groupId: "g1", sectionId: "s1" }))
    assert.isFalse(fromGroup(s))

    const g = signedIn(AppRoute.Home(), withGroup("admin"))
    g.send(Message.ClickedGroupSettings({ groupId: "g1" }))
      .expectExact(C.LoadMembers, C.LoadRoles)
      .resolve(C.LoadRoles, Message.LoadedRoles({ groupId: "g1", roles: [] }))
      .resolve(C.LoadMembers, Message.Ignored())
    g.send(Message.ClickedRoomSettings({ roomId: "r1" }))
    assert.isTrue(fromGroup(g))
  })

  it("a save that finishes after its editor closed doesn't reopen Group settings", () => {
    const s = signedIn(AppRoute.Home(), withGroup("admin"))
    s.send(Message.ClickedRoomSettings({ roomId: "r1" }))
    s.send(Message.SubmittedRoomSettings()).expectExact(C.SaveRoom).keepPending(C.SaveRoom)
    s.send(Message.ClosedSheet())
    s.resolve(C.SaveRoom, Message.SavedGroupLayout({ groupId: "g1", busy: "save-room" }))
    assert.isNull(s.model.ui.sheet)
    assert.notInclude(s.model.ui.busy, "save-room")
  })
})

describe("Up in an empty composer (Telegram desktop)", () => {
  const route = AppRoute.Conversation({ params: { conversationId: "c1" } })
  const msg = (id: string, seq: number, authorId: string) => ({
    id,
    conversationId: "c1",
    seq,
    authorId,
    kind: "text",
    body: `body ${id}`,
    deletedAt: null,
    threadRootId: null,
  })
  const given = (drafts: Record<string, string>) =>
    signedIn(route, (m) => ({
      ...m,
      store: {
        ...m.store,
        me: { person: { id: "p_me" } } as never,
        messages: { c1: [msg("a", 1, "p_me"), msg("b", 2, "p_me"), msg("c", 3, "p_sara")] as never },
      },
      ui: { ...m.ui, drafts },
    }))

  it("edits my last message here and focuses its field", () => {
    const s = given({}).send(Message.PressedComposerKey({ key: "ArrowUp", draftKey: "c1" }))
    assert.deepStrictEqual(s.model.ui.editing, { messageId: "b", body: "body b" })
    s.expectExact(C.FocusEdit.make({ messageId: "b" }))
  })

  it("does nothing while the draft has text", () => {
    const s = given({ c1: "hey" }).send(Message.PressedComposerKey({ key: "ArrowUp", draftKey: "c1" }))
    assert.isNull(s.model.ui.editing)
    s.expectNone()
  })
})
