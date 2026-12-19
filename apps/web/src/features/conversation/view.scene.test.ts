import { MAX_BODY, type Message as ChatMessage, type PersonWithStatus } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Menu as KitMenu, MenuEvents } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { LiveEditor } from "./editor.ts"
import { ackComposers } from "./editor.testing.ts"
import { permitted } from "../../app/permissions.testing.ts"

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
          members: { people: [ali], bots: [], guests: [], former: [] },
          lastReadSeq: 1,
          receipts: [],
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

describe("message context menu (right click, long press, ⋯)", () => {
  const menu = HtmlLocator.role("menu", { name: "Message actions" })
  const openIt = MenuEvents.RequestedOpen({ reason: "trigger-press", triggerId: null })

  it.effect("the kit's open request opens that message's menu in its pane; close and picks act", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, open({}))
      s.expect(menu).toBeAbsent()
      // The kit owns right click, the 500ms long press and Shift+F10; the App stores what it asks.
      // My message: opening it loads who read it.
      s.childEmit(KitMenu, "msg-main-m1", openIt).expectExact(C.LoadReadBy)
      s.resolve(C.LoadReadBy, Message.LoadedReadBy({ messageId: "m1", receipts: [] }))
      s.expect(menu).toExist()
      s.expect(Locator.inside(menu, HtmlLocator.role("menuitem", { name: "Copy text" }))).toExist()
      s.childEmit(KitMenu, "msg-main-m1", MenuEvents.Picked({ value: "copy" })).expectExact(C.CopyText)
      s.resolve(C.CopyText, Message.Copied()).expectExact(C.ExpireToast, C.ResetCopied)
      s.resolve(C.ExpireToast, Message.ClearedToast({ id: 1 })).resolve(C.ResetCopied, Message.ResetCopied())
      s.childEmit(KitMenu, "msg-main-m1", MenuEvents.RequestedClose({ reason: "item-press" }))
      s.expect(menu).toBeAbsent()
    }),
  )

  it.effect("⌄ in the reactions swaps the menu for every emoji; picking one reacts, joins Recent and closes", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, open({ menuFor: "m1" }))
      const picker = HtmlLocator.role("group", { name: "More reactions" })
      s.expect(picker).toBeAbsent()
      s.childEmit(KitMenu, "msg-main-m1", MenuEvents.Picked({ value: "moreReactions" }))
      s.expect(picker).toExist()
      s.expect(Locator.inside(menu, HtmlLocator.role("menuitem", { name: "Reply" }))).toBeAbsent()
      s.click(Locator.inside(picker, HtmlLocator.role("button", { name: "🤩" })))
        .expectExact(
          C.React.make({ messageId: "m1", emoji: "🤩", on: true }),
          C.SaveRecentEmoji.make({ recent: ["🤩"] }),
        )
        .resolve(C.React, Message.Ignored())
        .resolve(C.SaveRecentEmoji, Message.Ignored())
      s.expect(menu).toBeAbsent()
    }),
  )

  it.effect("closing the menu closes its emoji picker, so the next menu opens on the reactions", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, open({ menuFor: "m1", emoji: { key: "react:m1", query: "", tab: "smileys" } }))
      s.expect(HtmlLocator.role("group", { name: "More reactions" })).toExist()
      s.childEmit(KitMenu, "msg-main-m1", MenuEvents.RequestedClose({ reason: "outside-press" }))
      s.childEmit(KitMenu, "msg-main-m1", openIt).expectExact(C.LoadReadBy)
      s.resolve(C.LoadReadBy, Message.LoadedReadBy({ messageId: "m1", receipts: [] }))
      s.expect(HtmlLocator.role("group", { name: "More reactions" })).toBeAbsent()
      s.expect(Locator.inside(menu, HtmlLocator.role("menuitem", { name: "More reactions" }))).toExist()
    }),
  )

  it.effect("someone else's message has no Edit; Delete only with Manage messages (I own this Group)", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const theirs = { ...mine, id: "t1", seq: 2, authorId: "p_sara" } as unknown as ChatMessage
      const base = open({ menuFor: "t1" })
      ackComposers(s, { ...base, store: { ...base.store, messages: { c1: [mine, theirs] } } })
      s.expect(Locator.inside(menu, HtmlLocator.role("menuitem", { name: "Reply" }))).toExist()
      s.expect(Locator.inside(menu, HtmlLocator.role("menuitem", { name: "Edit" }))).toBeAbsent()
      s.expect(Locator.inside(menu, HtmlLocator.role("menuitem", { name: "Delete for everyone" }))).toExist()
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
          groups: permitted({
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
          }),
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
        conversations: { c1: { ...c1, members: { people: [ali, sara], bots: [], guests: [], former: [] } } },
        messages: { c1: list },
      },
    }
  }
  const row = (name: string) => Locator.and(Locator.tag("li"), Locator.attr("aria-label", new RegExp(`^${name},`)))

  it.effect(
    "mine sit right in the theme bubble (accent or gradient); others left; a 1:1 chat shows no names or avatars",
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
        // Only one other person: the chat header names Sara, the list doesn't, and no avatars.
        s.expect(Locator.inside(Locator.tag("li"), Locator.text("Sara", { exact: true }))).toHaveCount(0)
        s.expect(Locator.attr("data-sender")).toHaveCount(0)
        s.expect(Locator.attr("data-avatar-slot")).toHaveCount(0)
        const bubble = (cls: RegExp) => Locator.and(Locator.attr("data-bubble"), Locator.attr("class", cls))
        // Every bubble ends with its own time; no time sits outside one.
        s.expect(bubble(/\bbubble-me\b/)).toHaveText(/^mine\d/)
        s.expect(bubble(/bg-\[var\(--surface-2\)\]/)).toHaveCount(2)
        s.expect(Locator.inside(Locator.attr("data-bubble"), Locator.tag("time"))).toHaveCount(3)
        s.expect(Locator.inside(Locator.tag("li"), Locator.tag("time"))).toHaveCount(3)
      }),
  )

  /** The same list in a Room of Group g1, where Sara is an admin. */
  const inRoom = (list: ReadonlyArray<ChatMessage>): Model => {
    const base = withList(list)
    const c1 = base.store.conversations["c1"]!
    return {
      ...base,
      store: {
        ...base.store,
        groups: permitted({
          g1: {
            group: { id: "g1", name: "Team", ownerId: "p_ali", photoUpdatedAt: null, createdAt: 0 },
            sections: [],
            rooms: [
              {
                room: { id: "r1", groupId: "g1", sectionId: null, conversationId: "c1", name: "general", topic: null },
                unread: false,
                mentioned: false,
              },
            ],
            members: [
              { groupId: "g1", memberId: "p_ali", role: "owner", joinedAt: 0 },
              { groupId: "g1", memberId: "p_sara", role: "admin", joinedAt: 0 },
            ],
            me: {},
          } as never,
        }),
        conversations: {
          c1: { ...c1, conversation: { ...c1.conversation, kind: "room", groupId: "g1", roomId: "r1" } } as never,
        },
      },
    }
  }
  const runInRoom = [
    at("m1", "p_sara", "first", 0),
    at("m2", "p_sara", "second", 60_000, { editedAt: 70_000 }),
    at("m3", "p_ali", "mine", 120_000),
    at("m4", "p_sara", "again", 180_000),
  ]
  const rowOf = (s: { current: { all: (l: Locator.Locator) => ReadonlyArray<Locator.Node> } }, id: string) =>
    s.current.all(Locator.attr("data-message-id", id))[0]!

  it.effect("in a Room the name is the first line inside the first bubble of a run, with the role; never mine", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, inRoom(runInRoom))
      const sender = Locator.attr("data-sender")
      // m1 and m4 start runs; m2 continues m1; m3 is mine.
      s.expect(Locator.inside(Locator.attr("data-bubble"), sender)).toHaveCount(2)
      assert.isDefined(Locator.query(rowOf(s, "m1"), sender))
      assert.isUndefined(Locator.query(rowOf(s, "m2"), sender))
      assert.isUndefined(Locator.query(rowOf(s, "m3"), sender))
      assert.isDefined(Locator.query(rowOf(s, "m4"), sender))
      s.expect(Locator.inside(Locator.attr("data-message-id", "m1"), sender)).toHaveText("SaraAdmin")
      // Nothing floats above a bubble: every time is inside one, the edited mark beside it.
      s.expect(Locator.inside(Locator.attr("data-bubble"), Locator.tag("time"))).toHaveCount(4)
      s.expect(Locator.inside(Locator.tag("li"), Locator.tag("time"))).toHaveCount(4)
      assert.isDefined(Locator.query(rowOf(s, "m2"), Locator.inside(Locator.attr("data-meta"), Locator.text("edited"))))
    }),
  )

  it.effect("in a Room the avatar and the bubble's tail go on the last bubble of a run only", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, inRoom(runInRoom))
      const slot = Locator.attr("data-avatar-slot")
      // A slot on every row of others (so the bubbles line up), filled only on the last of a run.
      s.expect(slot).toHaveCount(3)
      const filled = (id: string) => (Locator.query(rowOf(s, id), slot)?.children?.length ?? 0) > 0
      assert.deepStrictEqual(["m1", "m2", "m4"].map(filled), [false, true, true])
      assert.isUndefined(Locator.query(rowOf(s, "m3"), slot))
      const tail = Locator.and(Locator.attr("data-bubble"), Locator.attr("class", /(^|\s)rounded-bl-\[5px\]/))
      s.expect(tail).toHaveCount(2)
      assert.isUndefined(Locator.query(rowOf(s, "m1"), tail))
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

describe("read receipts (WhatsApp/Telegram)", () => {
  const person = (id: string, name: string) =>
    ({
      person: { id, handle: name.toLowerCase(), displayName: name, avatarColor: "#7c3aed", createdAt: 0 },
      status: { presence: "online", dnd: false, custom: null },
    }) as unknown as PersonWithStatus
  const people = ["Sara", "Omar", "Lina", "Noor", "Hadi"].map((n) => person(`p_${n.toLowerCase()}`, n))
  const at = (id: string, seq: number, authorId = "p_ali") =>
    ({ ...mine, id, seq, authorId, body: id, createdAt: seq * 60_000 }) as unknown as ChatMessage
  const r = (memberId: string, deliveredSeq: number, readSeq: number) => ({ memberId, deliveredSeq, readSeq })
  const withConv = (
    list: ReadonlyArray<ChatMessage>,
    o: { kind?: "chat" | "room"; receipts?: ReadonlyArray<object>; ui?: Partial<Model["ui"]> } = {},
  ): Model => {
    const base = open(o.ui ?? {})
    const c1 = base.store.conversations["c1"]!
    return {
      ...base,
      store: {
        ...base.store,
        conversations: {
          c1: {
            ...c1,
            conversation: { ...c1.conversation, kind: o.kind ?? "chat" },
            members: { people: [ali, ...people], bots: [], guests: [], former: [] },
            receipts: o.receipts ?? [],
          } as never,
        },
        messages: { c1: list },
      },
    }
  }
  const receipt = (state: string) => Locator.attr("data-receipt", state)
  /** The message row whose bubble says `body`. */
  const rowOf = (s: { current: { all: (l: Locator.Locator) => ReadonlyArray<Locator.Node> } }, body: string) =>
    s.current.all(Locator.attr("data-side")).find((n) => Locator.query(n, Locator.text(body, { exact: true })))!

  it.effect("my bubbles show sent, delivered and read checks in fixed-size boxes; others' show none", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const list = [at("a", 1), at("b", 2), at("c", 3), at("x", 4, "p_sara")]
      ackComposers(s, withConv(list, { receipts: [r("p_sara", 2, 1)] }))
      s.expect(receipt("read")).toHaveCount(1)
      s.expect(receipt("delivered")).toHaveCount(1)
      s.expect(receipt("sent")).toHaveCount(1)
      s.expect(receipt("read")).toHaveAttribute("class", /text-\[var\(--bubble-me-read\)\]/)
      s.expect(receipt("read")).toHaveAccessibleName("Read")
      // The box never resizes: always 16×16, and the slot one line high.
      s.expect(Locator.and(Locator.attr("data-receipt"), Locator.attr("class", /\bh-4 w-4\b/))).toHaveCount(3)
      // Every bubble's time slot is one line high; Sara's has the time only, no checks box.
      s.expect(Locator.and(Locator.attr("data-meta"), Locator.attr("class", /\bh-4\b/))).toHaveCount(4)
      // A receipt arriving changes the glyph only.
      ackComposers(s, withConv(list, { receipts: [r("p_sara", 3, 3)] }))
      s.expect(receipt("read")).toHaveCount(3)
    }),
  )

  it.effect("a pending message shows a clock in the same box", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const pending = {
        "s1-0": {
          clientId: "s1-0",
          conversationId: "c1",
          body: "wait",
          threadRootId: null,
          alsoSentToRoom: false,
          replyToId: null,
          failed: false,
        },
      }
      ackComposers(s, withConv([], { ui: { pending } }))
      s.expect(receipt("pending")).toHaveAccessibleName("Sending")
    }),
  )

  it.effect("in a room, faces sit only on my latest read message: at most 3, then +N, in a reserved box", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const list = [at("a", 1), at("b", 2), at("c", 3)]
      const receipts = [r("p_sara", 3, 2), r("p_omar", 2, 2), r("p_lina", 2, 2), r("p_noor", 2, 2), r("p_hadi", 1, 1)]
      ackComposers(s, withConv(list, { kind: "room", receipts }))
      const faces = Locator.attr("data-faces")
      s.expect(Locator.and(faces, Locator.attr("class", /\bw-12\b/))).toHaveCount(3)
      const named = Locator.and(faces, Locator.attr("aria-label"))
      s.expect(named).toHaveCount(1)
      s.expect(named).toHaveAttribute("aria-label", "Read by Sara, Omar, Lina and 1 more")
      assert.isDefined(Locator.query(rowOf(s, "b"), named), "on b, the latest message anyone read")
      assert.isDefined(Locator.query(rowOf(s, "b"), Locator.text("+1", { exact: true })))
    }),
  )

  it.effect("N new messages sits above the first unread from someone else, not above mine", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const list = [at("a", 1, "p_sara"), at("b", 2), at("c", 3, "p_sara"), at("d", 4, "p_omar")]
      const unread = { conversationId: "c1", seq: 1, until: 4, pages: 0, loading: false, scrolled: true }
      ackComposers(s, withConv(list, { ui: { unread } }))
      const divider = Locator.attr("id", "unread-divider")
      s.expect(divider).toHaveText("2 new messages")
      // It comes right before c's row.
      const items = s.current.all(Locator.inside(Locator.attr("aria-label", "Messages"), Locator.tag("li")))
      const i = items.findIndex((n) => (n as { attrs?: Record<string, unknown> }).attrs?.["id"] === "unread-divider")
      assert.strictEqual(items[i + 1], rowOf(s, "c"))
      // A message arriving while I'm here doesn't raise the count.
      ackComposers(s, withConv([...list, at("e", 5, "p_sara")], { ui: { unread } }))
      s.expect(divider).toHaveText("2 new messages")
      // Only my messages past the mark: no divider.
      ackComposers(s, withConv([at("a", 1, "p_sara"), at("b", 2)], { ui: { unread } }))
      s.expect(divider).toBeAbsent()
    }),
  )

  it.effect("the card's first item is Read by for my message, absent for others'; right-click opens it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const list = [at("a", 1), at("x", 2, "p_sara")]
      const receipts = [r("p_sara", 1, 1)]
      ackComposers(s, withConv(list, { receipts }))
      s.childEmit(
        KitMenu,
        "msg-main-a",
        MenuEvents.RequestedOpen({ reason: "trigger-press", triggerId: null }),
      ).expectExact(C.LoadReadBy)
      s.expect(Locator.attr("data-meta")).toExist()
      const menu = HtmlLocator.role("menu", { name: "Message actions" })
      s.expect(menu).toExist()
      // The reactions float above in their own capsule; the card under them starts with Read by.
      const first = s.current.all(Locator.inside(menu, Locator.attr("role", "menuitem")))[8]! // 7 reactions and ⌄
      assert.match(Locator.textOf(first), /Loading…/)
      s.expect(Locator.attr("data-read-by")).toExist()
      s.resolve(C.LoadReadBy, Message.LoadedReadBy({ messageId: "a", receipts: [] }))
      // Someone else's message: no Read by.
      ackComposers(s, withConv(list, { receipts, ui: { menuFor: "x" } }))
      s.expect(menu).toExist()
      s.expect(Locator.attr("data-read-by")).toBeAbsent()
      // Expanded, with the loaded list.
      const readBy = {
        messageId: "a",
        open: true,
        list: [{ memberId: "p_sara", state: "read", deliveredAt: 0, readAt: 0 }],
      }
      ackComposers(s, withConv(list, { receipts, ui: { menuFor: "a", readBy: readBy as never } }))
      s.expect(HtmlLocator.role("group", { name: "Read by" })).toHaveText(/Sara.*Read /)
      s.expect(Locator.inside(Locator.attr("data-read-by"), Locator.attr("aria-expanded", "true"))).toExist()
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
        conversations: { c1: { ...c1, members: { people: [ali, sara], bots: [], guests: [], former: [] } } },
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
      // Reply is in the message's menu (no hover bar).
      s.childEmit(KitMenu, "msg-main-m_s", MenuEvents.Picked({ value: "reply" })).resolve(
        C.FocusComposer,
        Message.Ignored(),
      )
      s.expect(strip).toHaveText(/Replying to Sara\s*Dinner at 8\? Or 9/)
      s.click(HtmlLocator.role("button", { name: "Cancel reply" }))
      s.expect(strip).toBeAbsent()
    }),
  )

  // Telegram desktop: a double click on a message replies to it; a double tap reacts with 👍 instead.
  const row = Locator.inside(Locator.attr("data-message-id", "m_s"), Locator.attr("data-bubble"))
  const dbl = (pointerType: "mouse" | "touch") => ({ button: 0, x: 0, y: 0, pointerType, pointerId: 1 })

  it.effect("a double click replies, a double tap toggles 👍", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withList([theirs]))
      s.fire(row, "dblclick", dbl("mouse")).resolve(C.FocusComposer, Message.Ignored())
      s.expect(strip).toHaveText(/Replying to Sara/)
      s.fire(row, "dblclick", dbl("touch"))
        .expectExact(C.React.make({ messageId: "m_s", emoji: "👍", on: true }))
        .resolve(C.React, Message.Ignored())
    }),
  )

  it.effect("the hover bar's quick reactions react, and take my own reaction back", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const reacted = { ...theirs, reactions: [{ emoji: "🔥", memberIds: ["p_ali"] }] } as unknown as ChatMessage
      ackComposers(s, withList([reacted]))
      const bar = Locator.inside(Locator.attr("data-message-id", "m_s"), Locator.attr("data-quick-reactions"))
      s.click(Locator.inside(bar, Locator.attr("aria-label", "React with 👍")))
        .expectExact(C.React.make({ messageId: "m_s", emoji: "👍", on: true }))
        .resolve(C.React, Message.Ignored())
      s.click(Locator.inside(bar, Locator.attr("aria-label", "React with 🔥")))
        .expectExact(C.React.make({ messageId: "m_s", emoji: "🔥", on: false }))
        .resolve(C.React, Message.Ignored())
    }),
  )

  it.effect("a thread reply also sent to the room names its thread inside the bubble and opens it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const root = { ...theirs, replyCount: 4 } as ChatMessage
      const reply = { ...mine, id: "m_t", body: "look", threadRootId: "m_s", alsoSentToRoom: true } as ChatMessage
      ackComposers(s, withList([root, reply]))
      const card = Locator.attr("data-thread-quote")
      s.expect(card).toHaveText(/Thread · Sara\s*4 replies\s*Dinner at 8\? Or 9/)
      s.expect(Locator.text("Replied in a thread")).toBeAbsent()
      s.click(card)
        .expectExact(C.OpenThread.make({ rootId: "m_s" }), C.MarkThreadRead.make({ rootId: "m_s" }))
        .resolve(C.OpenThread, Message.Ignored())
        .resolve(C.MarkThreadRead, Message.Interacted())
      s.expectMount(
        Locator.inside(Locator.attr("data-pane", "thread"), Locator.attr("contenteditable")),
        LiveEditor({ key: "t:m_s", text: "", sel: null, picking: false, multiline: false }),
      )
    }),
  )

  it.effect("a deleted message is hidden; a deleted thread root with replies stays as Message deleted", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(
        s,
        withList([
          theirs,
          { ...mine, id: "m_gone", body: "", createdAt: 60_000, deletedAt: 61_000 } as ChatMessage,
          { ...mine, id: "m_root", body: "", createdAt: 90_000, deletedAt: 91_000, replyCount: 2 } as ChatMessage,
        ]),
      )
      s.expect(Locator.text("Message deleted")).toHaveCount(1)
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

describe("someone is writing", () => {
  const sara = { ...ali, person: { ...ali.person, id: "p_sara", handle: "sara", displayName: "Sara Q" } } as never
  const typing = (ids: ReadonlyArray<string>): Model => {
    const base = open({})
    const c1 = base.store.conversations.c1!
    return {
      ...base,
      store: {
        ...base.store,
        conversations: { c1: { ...c1, members: { people: [ali, sara], bots: [], guests: [], former: [] } } as never },
        typing: { c1: Object.fromEntries(ids.map((id) => [id, 1])) },
      },
    }
  }
  const row = Locator.attr("data-typing")

  it.effect("the last row of the messages: the writer's photo and three bouncing dots", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, typing(["p_sara"]))
      s.expect(row).toHaveCount(1)
      s.expect(row).toHaveAttribute("aria-label", /Sara/)
      s.expect(Locator.attr("class", /typing-dots/)).toHaveCount(1)
      const dots = s.current.all(Locator.attr("class", /typing-dots/))[0]!
      assert.strictEqual(dots.children?.length, 3)
      // The photo sits beside the dots.
      assert.strictEqual(s.current.all(row)[0]!.children?.length, 2)
    }),
  )

  it.effect("nothing while only I am writing", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, typing(["p_ali"]))
      s.expect(row).toHaveCount(0)
    }),
  )
})
