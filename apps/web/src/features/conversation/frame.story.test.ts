import { assert, describe, it } from "@effect/vitest"
import { Story } from "effect/ui/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { Sheet } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { inRoom, msg, props, route } from "./frame.testing.ts"
import { memberCount, memberSections, membersShown } from "./members.ts"
import { snippet, splitHits } from "./search.ts"

const start = (...a: Parameters<typeof inRoom>) => Story.start(App, { ...props, route }).given(inRoom(...a))
const ran = (s: { pending: ReadonlyArray<{ command: { name: string; args: unknown } }> }, name: string) =>
  s.pending.filter((p) => p.command.name === name).map((p) => p.command.args)

describe("members panel: who's here", () => {
  const names = (m: ReturnType<typeof inRoom>) =>
    memberSections(m, "c1").map((s) => [
      s.key,
      s.rows.map((r) => (r.kind === "person" ? r.p.person.displayName : r.b.bot.displayName)),
    ])

  it("groups by real presence: admins here, Online, Away, Offline, then Bots, by name", () => {
    assert.deepStrictEqual(names(inRoom()), [
      ["admins", ["Ali"]],
      // Cy is Away: never under Online.
      ["away", ["Cy"]],
      // An offline admin is offline first: who's here is what the panel answers.
      ["offline", ["Ben", "Dee"]],
      ["bots", ["Atlas"]],
    ])
  })

  it("Do not disturb counts as Online; a live presence change moves a person between sections", () => {
    const m = inRoom()
    const live = {
      ...m,
      store: {
        ...m.store,
        presence: {
          p_cy: { presence: "online", dnd: true, custom: null, lastSeen: null },
          p_dee: { presence: "away", dnd: false, custom: null, lastSeen: null },
        },
      },
    } as typeof m
    assert.deepStrictEqual(names(live), [
      ["admins", ["Ali"]],
      ["online", ["Cy"]],
      ["away", ["Dee"]],
      ["offline", ["Ben"]],
      ["bots", ["Atlas"]],
    ])
  })

  it("one member count: people as members, Bots only when there are some", () => {
    assert.strictEqual(memberCount(4, 2), "4 members · 2 Bots")
    assert.strictEqual(memberCount(1, 1), "1 member · 1 Bot")
    assert.strictEqual(memberCount(3, 0), "3 members")
  })

  it("leaves empty sections out", () => {
    const m = inRoom()
    const c1 = m.store.conversations["c1"]!
    const alone = {
      ...m,
      store: {
        ...m.store,
        conversations: {
          c1: { ...c1, members: { people: c1.members.people.slice(3), bots: [], guests: [], former: [] } },
        },
      },
    }
    assert.deepStrictEqual(
      memberSections(alone, "c1").map((s) => s.key),
      ["admins"],
    )
  })

  it("docks open by default when it fits; an open thread takes that side; a 1:1 chat has none", () => {
    assert.strictEqual(membersShown(inRoom()), "docked")
    assert.isNull(membersShown(inRoom({ ui: { threadRootId: "m1" } })))
    assert.isNull(membersShown(inRoom({ ui: { membersOpen: false } })))
    const m = inRoom()
    const chat = {
      ...m,
      route: AppRoute.Conversation({ params: { conversationId: "c1" } }),
      store: {
        ...m.store,
        conversations: {
          c1: {
            ...m.store.conversations["c1"]!,
            conversation: { ...m.store.conversations["c1"]!.conversation, kind: "chat" as const },
          },
        },
      },
    }
    assert.isNull(membersShown(chat))
  })

  it("the toggle closes it and saves that on this device; again opens it", () => {
    const s = start()
    s.send(Message.ClickedMembers())
    assert.isFalse(s.model.ui.membersOpen)
    assert.deepStrictEqual(ran(s, "SaveMembersOpen"), [{ open: false }])
    s.resolve(C.SaveMembersOpen, Message.Ignored())
    s.send(Message.ClickedMembers())
    assert.isTrue(s.model.ui.membersOpen)
    assert.deepStrictEqual(ran(s, "SaveMembersOpen"), [{ open: true }])
  })

  it("with a thread open, the toggle closes the thread and shows members", () => {
    const s = start({ ui: { threadRootId: "m1", membersOpen: true } })
    s.send(Message.ClickedMembers())
    assert.isNull(s.model.ui.threadRootId)
    assert.isTrue(s.model.ui.membersOpen)
    assert.strictEqual(membersShown(s.model), "docked")
  })

  it("too narrow to dock: it opens over the page for this visit only, and the saved choice stays", () => {
    const s = start({ windowWidth: 1000, ui: { membersOpen: false } })
    assert.isNull(membersShown(s.model))
    s.send(Message.ClickedMembers())
    assert.strictEqual(membersShown(s.model), "over")
    assert.isFalse(s.model.ui.membersOpen)
    assert.deepStrictEqual(ran(s, "SaveMembersOpen"), [])
    s.send(Message.PressedEscape())
    assert.isNull(membersShown(s.model))
  })

  it("a member's card opens and closes; leaving the room closes it", () => {
    const s = start()
    s.send(Message.ClickedMember({ memberId: "p_cy", y: 200 }))
    assert.deepStrictEqual(s.model.ui.memberCard, { id: "p_cy", y: 200 })
    s.send(Message.PressedEscape())
    assert.isNull(s.model.ui.memberCard)
    s.send(Message.ClickedMember({ memberId: "p_cy", y: 200 }))
    s.send(Message.ChangedRoute({ route: AppRoute.Home() }))
    assert.isNull(s.model.ui.memberCard)
  })

  // Each delay comes back as the ElapsedSenderHover it was made with: `elapsed` replays the latest one.
  const elapsed = (s: ReturnType<typeof start>) => {
    const args = ran(s, "SenderHoverDelay").at(-1) as { token: number; memberId: string; x: number; y: number }
    s.resolve(C.SenderHoverDelay, Message.ElapsedSenderHover(args))
  }

  it("resting on a sender shows their card after a delay; leaving hides it unless the pointer reaches the card", () => {
    const s = start()
    s.send(Message.HoveredSender({ memberId: "p_cy", x: 300, y: 200 }))
    assert.isNull(s.model.ui.memberCard)
    elapsed(s)
    assert.deepStrictEqual(s.model.ui.memberCard, { id: "p_cy", x: 300, y: 200 })
    // Leaving for the card: the hide is cancelled.
    s.send(Message.LeftSender())
    s.keepPending(C.SenderHoverDelay)
    s.send(Message.EnteredSenderCard())
    elapsed(s)
    assert.strictEqual(s.model.ui.memberCard!.id, "p_cy")
    // Leaving the card for nowhere: it hides.
    s.send(Message.LeftSender())
    elapsed(s)
    assert.isNull(s.model.ui.memberCard)
  })

  it("a hover that left before its delay never shows", () => {
    const s = start()
    s.send(Message.HoveredSender({ memberId: "p_cy", x: 300, y: 200 }))
    const show = ran(s, "SenderHoverDelay")[0] as { token: number; memberId: string; x: number; y: number }
    s.keepPending(C.SenderHoverDelay)
    s.send(Message.LeftSender())
    s.resolve(C.SenderHoverDelay, Message.ElapsedSenderHover(show))
    elapsed(s)
    assert.isNull(s.model.ui.memberCard)
  })

  it("leaving the page before the hover delay ends never shows the card there", () => {
    const s = start()
    s.send(Message.HoveredSender({ memberId: "p_cy", x: 300, y: 200 }))
    const show = ran(s, "SenderHoverDelay")[0] as { token: number; memberId: string; x: number; y: number }
    s.keepPending(C.SenderHoverDelay)
    s.send(Message.ChangedRoute({ route: AppRoute.Home() }))
    s.resolve(C.SenderHoverDelay, Message.ElapsedSenderHover(show))
    assert.isNull(s.model.ui.memberCard)
  })

  it("a sender's click opens their profile and closes the hover card", () => {
    const s = start()
    s.send(Message.HoveredSender({ memberId: "p_cy", x: 300, y: 200 }))
    elapsed(s)
    s.send(Message.ClickedProfile({ memberId: "p_cy" }))
    assert.isNull(s.model.ui.memberCard)
    assert.deepStrictEqual(s.model.ui.sheet, Sheet.Profile({ id: "p_cy" }))
  })
})

describe("search in the top bar", () => {
  it("one letter doesn't search; two do, for this conversation", () => {
    const s = start()
    s.send(Message.ChangedSearch({ value: "l" }))
    assert.deepStrictEqual(ran(s, "SearchMessages"), [])
    s.send(Message.ChangedSearch({ value: " la " }))
    assert.deepStrictEqual(ran(s, "SearchMessages"), [{ conversationId: "c1", query: "la" }])
    assert.isNull(s.model.ui.search?.results)
  })

  it("an answer for older words is dropped", () => {
    const s = start()
    s.send(Message.ChangedSearch({ value: "lau" })).keepPending(C.SearchMessages)
    s.send(Message.ChangedSearch({ value: "launch" })).keepPending(C.SearchMessages)
    s.send(Message.LoadedSearch({ conversationId: "c1", query: "lau", results: [msg({ id: "x", seq: 9 })] }))
    assert.strictEqual(s.model.ui.search?.results, null)
    s.resolve(
      C.SearchMessages,
      Message.LoadedSearch({ conversationId: "c1", query: "launch", results: [msg({ id: "y", seq: 8 })] }),
    )
    assert.deepStrictEqual(
      s.model.ui.search?.results?.map((m) => m.id),
      ["y"],
    )
  })

  const searched = (results: ReadonlyArray<ReturnType<typeof msg>>, o: Parameters<typeof inRoom>[0] = {}) =>
    start(o)
      .send(Message.ChangedSearch({ value: "hi" }))
      .resolve(C.SearchMessages, Message.LoadedSearch({ conversationId: "c1", query: "hi", results }))

  it("a loaded hit scrolls to it; an older one loads pages until it's there; a thread reply opens its thread", () => {
    const loaded = msg({ id: "m5", seq: 5 })
    const older = msg({ id: "m2", seq: 2 })
    const reply = msg({ id: "r1", seq: 7, threadRootId: "m5" })

    const s = searched([reply, loaded, older], { messages: [loaded] }).send(
      Message.ClickedSearchResult({ messageId: "m5" }),
    )
    assert.deepStrictEqual(ran(s, "LoadUntil"), [])
    assert.deepStrictEqual(ran(s, "RevealMessage"), [{ messageId: "m5", pane: "main" }])
    assert.isFalse(s.model.ui.search?.open)

    const t = searched([reply, loaded, older], { messages: [loaded] }).send(
      Message.ClickedSearchResult({ messageId: "m2" }),
    )
    assert.deepStrictEqual(ran(t, "LoadUntil"), [{ conversationId: "c1", seq: 2, beforeSeq: 5 }])
    assert.deepStrictEqual(ran(t, "RevealMessage"), [{ messageId: "m2", pane: "main" }])

    const u = searched([reply], { messages: [loaded] }).send(Message.ClickedSearchResult({ messageId: "r1" }))
    assert.strictEqual(u.model.ui.threadRootId, "m5")
    assert.deepStrictEqual(ran(u, "OpenThread"), [{ rootId: "m5" }])
    assert.deepStrictEqual(ran(u, "RevealMessage"), [{ messageId: "r1", pane: "thread" }])
  })

  it("a result id that isn't in the results does nothing", () => {
    const s = searched([msg({ id: "m1", seq: 1 })]).send(Message.ClickedSearchResult({ messageId: "nope" }))
    assert.deepStrictEqual(s.pending, [])
  })

  it("Escape clears it; on a phone Back closes it, on desktop a click away only hides the results", () => {
    const s = searched([]).send(Message.ClosedSearch())
    assert.strictEqual(s.model.ui.search?.query, "hi")
    assert.isFalse(s.model.ui.search?.open)
    s.send(Message.PressedEscape())
    assert.isNull(s.model.ui.search)
    const p = start({ mobile: true })
    p.send(Message.OpenedSearch())
    p.send(Message.ClosedSearch())
    assert.isNull(p.model.ui.search)
  })

  it("marks every hit, any case, and starts a long snippet near the first", () => {
    assert.deepStrictEqual(splitHits("Launch the LAUNCH", "launch"), [
      { text: "Launch", hit: true },
      { text: " the ", hit: false },
      { text: "LAUNCH", hit: true },
    ])
    assert.deepStrictEqual(splitHits("no match", "zz"), [{ text: "no match", hit: false }])
    assert.strictEqual(snippet("short one", "one"), "short one")
    assert.match(snippet(`${"word ".repeat(30)}needle`, "needle"), /^….*needle$/)
  })
})
