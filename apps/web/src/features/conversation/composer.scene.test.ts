import type { PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { LiveEditor } from "./editor.ts"
import { ackComposers } from "./editor.testing.ts"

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
          conversation: { id: "c1", kind: "chat", roomId: null, groupId: null, botId: null, createdAt: 0 },
          members: { people: [ali], bots: [], guests: [], former: [] },
          lastReadSeq: 0,
        } as never,
      },
      messages: { c1: [] },
    },
    ui: { ...m.ui, ...ui },
  }
}

const box = HtmlLocator.role("textbox", { name: "Message" })
const editor = (text: string, o: Partial<{ sel: { start: number; end: number } | null; multiline: boolean }> = {}) =>
  LiveEditor({ key: "c1", text, sel: o.sel ?? null, picking: false, multiline: o.multiline ?? false })

describe("live Markdown composer", () => {
  it.effect("is a plaintext-only editor whose typed text becomes the draft", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(open({}))
      s.expect(box).toHaveAttribute("contenteditable", "plaintext-only")
      s.expectMount(editor(""))
        .mounted(box, LiveEditor, { _tag: "Input", text: "**hi**" })
        .expectMount(editor("**hi**"))
        // Typing still tells the others.
        .resolve(C.SendTyping, Message.CooledTyping({ where: "c1" }))
      s.expect(HtmlLocator.role("button", { name: "Send" })).toBeDisabled(false)
    }),
  )

  it.effect("selecting text shows the format menu; Bold wraps the selection and keeps it selected", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(open({ drafts: { c1: "make it bold" } }))
      s.expectMount(editor("make it bold"))
      s.expect(HtmlLocator.role("toolbar", { name: "Format" })).toBeAbsent()
      s.mounted(box, LiveEditor, { _tag: "Select", start: 8, end: 12, x: 40, y: 0 })
        .expectMount(editor("make it bold", { sel: { start: 8, end: 12 } }))
        .click(HtmlLocator.role("button", { name: "Bold" }))
        .expectMount(editor("make it **bold**", { sel: { start: 10, end: 14 } }))
    }),
  )

  it.effect("a ⌘B from the editor formats the same way", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(open({ drafts: { c1: "so" }, selection: { key: "c1", start: 0, end: 2, x: 0, y: 0 } }))
      s.expectMount(editor("so", { sel: { start: 0, end: 2 } }))
        .mounted(box, LiveEditor, { _tag: "Format", format: "italic" })
        .expectMount(editor("_so_", { sel: { start: 1, end: 3 } }))
    }),
  )

  it.effect("on a phone the pill still has the expand button next to the paperclip", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, { ...open({}), mobile: true })
      s.expect(HtmlLocator.role("button", { name: "Expand editor" })).toExist()
    }),
  )

  it.effect("the full editor opens with a toolbar, sends, and collapses back keeping the draft", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const dialog = HtmlLocator.role("dialog", { name: "Write a message" })
      s.given(open({ drafts: { c1: "draft" } }))
      s.expectMount(editor("draft"))
        .click(HtmlLocator.role("button", { name: "Expand editor" }))
        .expectMount(editor("draft", { multiline: true }))
      s.expect(dialog).toExist()
      for (const name of ["Bold", "Italic", "Strike", "Code", "Link", "Bullets", "Numbers", "Quote", "Code block"]) {
        s.expect(HtmlLocator.role("button", { name })).toExist()
      }
      s.click(HtmlLocator.role("button", { name: "Quote" })).expectMount(
        editor("> draft", { sel: { start: 7, end: 7 }, multiline: true }),
      )
      s.click(HtmlLocator.role("button", { name: "Collapse editor" })).expectMount(
        editor("> draft", { sel: { start: 7, end: 7 } }),
      )
      s.expect(dialog).toBeAbsent()
    }),
  )

  it.effect("a click outside the full editor collapses it, keeping the draft", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(open({ drafts: { c1: "draft" } }))
      s.expectMount(editor("draft"))
        .click(HtmlLocator.role("button", { name: "Expand editor" }))
        .expectMount(editor("draft", { multiline: true }))
      s.click(Locator.attr("data-full-editor-scrim")).expectMount(editor("draft"))
      s.expect(HtmlLocator.role("dialog", { name: "Write a message" })).toBeAbsent()
    }),
  )
})

describe("a picked mention", () => {
  it.effect("puts the caret after it, not where the old selection was", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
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
      const m = open({ drafts: { c1: "hi @sa" }, selection: { key: "c1", start: 6, end: 6, x: 0, y: 0 } })
      const c1 = m.store.conversations["c1"]!
      s.given({
        ...m,
        store: {
          ...m.store,
          conversations: { c1: { ...c1, members: { people: [ali, sara], bots: [], guests: [], former: [] } } },
        },
      })
      s.expectMount(
        LiveEditor({ key: "c1", text: "hi @sa", sel: { start: 6, end: 6 }, picking: true, multiline: false }),
      )
        .mounted(HtmlLocator.role("textbox", { name: "Message Sara" }), LiveEditor, { _tag: "Key", key: "Enter" })
        .expectMount(LiveEditor({ key: "c1", text: "hi @sara ", sel: null, picking: false, multiline: false }))
    }),
  )
})

describe("the emoji panel", () => {
  const button = HtmlLocator.role("button", { name: "Emoji" })
  const panel = HtmlLocator.role("dialog", { name: "Emoji" })

  it.effect("opens from the composer and closes on Escape", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(open({}))
      s.expectMount(editor(""))
      s.expect(button).toHaveAttribute("aria-expanded", "false")
      s.expect(panel).toBeAbsent()
      s.click(button)
      s.expect(button).toHaveAttribute("aria-expanded", "true")
      s.expect(HtmlLocator.role("searchbox", { name: "Search emoji" })).toExist()
      s.expect(HtmlLocator.role("tab", { name: "Smileys & people" })).toHaveAttribute("aria-selected", "true")
      s.expect(HtmlLocator.role("tab", { name: "Recent" })).toBeAbsent()
      s.fireDocument("keydown", { key: "Escape" })
      s.expect(panel).toBeAbsent()
    }),
  )

  it.effect("a picked emoji goes in at the caret, the caret after it, and the panel stays open", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(open({ drafts: { c1: "hi there" }, selection: { key: "c1", start: 2, end: 2, x: 0, y: 0 } }))
      s.expectMount(editor("hi there", { sel: { start: 2, end: 2 } }))
        .click(button)
        .click(HtmlLocator.role("button", { name: "😂" }))
        .resolve(C.SaveRecentEmoji, Message.Ignored())
        .expectMount(editor("hi😂 there", { sel: { start: 4, end: 4 } }))
      s.expect(panel).toExist()
    }),
  )

  it.effect("search filters, and says when nothing matches", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const search = HtmlLocator.role("searchbox", { name: "Search emoji" })
      s.given(open({}))
      s.expectMount(editor(""))
      s.click(button).type(search, "pizza")
      s.expect(HtmlLocator.role("button", { name: "🍕" })).toExist()
      s.expect(HtmlLocator.role("button", { name: "😀" })).toBeAbsent()
      s.type(search, "zzzz")
      s.expect(panel).toHaveText(/No emoji found/)
    }),
  )

  it.effect("a picked emoji shows in a Recent tab", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(open({}))
      s.expectMount(editor(""))
      s.click(button).click(HtmlLocator.role("tab", { name: "Food & drink" }))
      s.click(HtmlLocator.role("button", { name: "🍕" })).resolve(C.SaveRecentEmoji, Message.Ignored())
      s.click(HtmlLocator.role("tab", { name: "Recent" }))
      s.expect(HtmlLocator.role("tab", { name: "Recent" })).toHaveAttribute("aria-selected", "true")
      s.expect(HtmlLocator.role("button", { name: "🍕" })).toExist()
    }),
  )

  it.effect("the first pick keeps the category open, so a second can follow", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(open({}))
      s.expectMount(editor(""))
      s.click(button)
        .click(HtmlLocator.role("button", { name: "😂" }))
        .resolve(C.SaveRecentEmoji, Message.Ignored())
      s.expect(HtmlLocator.role("tab", { name: "Smileys & people" })).toHaveAttribute("aria-selected", "true")
      s.expect(HtmlLocator.role("button", { name: "😀" })).toExist()
    }),
  )

  it.effect("Enter in the search doesn't send the draft", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const search = HtmlLocator.role("searchbox", { name: "Search emoji" })
      s.given(open({ drafts: { c1: "hi" } }))
      s.expectMount(editor("hi"))
      s.click(button).type(search, "pizza")
      s.fire(search, "keydown", { key: "Enter" })
      s.expect(search).toHaveValue("pizza")
      s.expectMount(editor("hi"))
    }),
  )
})
