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
import { recentPeople } from "./view.ts"

const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const
const route = AppRoute.Home()

const person = (id: string, name: string) =>
  ({
    person: { id, handle: id.slice(2), displayName: name, avatarColor: "#0f766e", photoUpdatedAt: null, createdAt: 0 },
    status: { presence: "online", dnd: false, custom: null },
  }) as unknown as PersonWithStatus

const chatWith = (p: PersonWithStatus, at: number) =>
  ({
    type: "conversation",
    conversation: { id: `c_${p.person.id}`, kind: "chat", groupId: null, name: null },
    members: { people: [p], bots: [], guests: [], former: [] },
    lastMessage: { createdAt: at },
    unread: false,
    mentioned: false,
  }) as never

const people = ["Ann", "Bo", "Cat", "Dan", "Eve", "Fay"].map((n) => person(`p_${n.toLowerCase()}`, n))

/** Signed in with six Chats (Ann oldest … Fay newest) and a newer Bot chat, the New dialog open. */
const open = (home = people.map((p, i) => chatWith(p, 1000 + i))): Model => {
  const m = initialModel({ ...props, route })
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: {
      ...m.store,
      me: person("p_me", "Me"),
      // A Bot chat with someone in it is still not a person to suggest.
      home: [
        ...home,
        {
          type: "conversation",
          conversation: { id: "c_bot", kind: "bot-chat", groupId: null, name: null },
          members: { people: [person("p_zed", "Zed")], bots: [], guests: [], former: [] },
          lastMessage: { createdAt: 9999 },
          unread: false,
          mentioned: false,
        } as never,
      ],
    },
    ui: { ...m.ui, newOpen: true, newKind: "chat" },
  }
}

const dialog = HtmlLocator.role("dialog")
const recent = HtmlLocator.role("list", { name: "Recent" })
const tab = (name: string) => HtmlLocator.role("tab", { name })

describe("New dialog", () => {
  it.effect("its title follows the tab: New Chat, New Group, New Bot", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(open())
      s.expect(HtmlLocator.role("dialog", { name: "New Chat" })).toExist()
      s.expect(Locator.inside(dialog, HtmlLocator.role("heading", { name: "New Chat" }))).toExist()
      s.click(tab("Group"))
      s.expect(HtmlLocator.role("dialog", { name: "New Group" })).toExist()
      s.click(tab("Bot"))
      s.expect(HtmlLocator.role("heading", { name: "New Bot" })).toExist()
      s.expect(HtmlLocator.role("heading", { name: "New" })).toBeAbsent()
    }),
  )

  it.effect("before typing, the 5 people I chatted with last show, newest first; one opens the Chat", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(open())
      s.expect(Locator.inside(recent, HtmlLocator.role("button"))).toHaveCount(5)
      s.expect(Locator.inside(recent, Locator.text("Ann", { exact: true }))).toBeAbsent()
      s.click(Locator.inside(recent, HtmlLocator.role("button", { name: /^Fay/ })))
      s.expectExact(C.OpenChat.make({ personId: "p_fay" })).resolve(C.OpenChat, Message.Ignored())
    }),
  )

  it.effect("typing swaps the suggestions for the search results; no Chats yet shows no Recent list", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      s.given(open())
      s.type(HtmlLocator.role("searchbox", { name: "Search people" }), "ze")
      s.expectExact(C.SearchPeople.make({ query: "ze" }))
      s.resolve(C.SearchPeople, Message.LoadedPeople({ query: "ze", people: [] }))
      s.expect(recent).toBeAbsent()
      s.expect(Locator.text("No one found.")).toExist()
      s.given(open([]))
      s.expect(recent).toBeAbsent()
      s.expect(Locator.text("Recent", { exact: true })).toBeAbsent()
    }),
  )
})

describe("recentPeople", () => {
  it("skips Bot chats, sorts by the last message, caps at the limit", () => {
    const names = recentPeople(open(), 3).map((p) => p.person.displayName)
    if (names.join() !== "Fay,Eve,Dan") throw new Error(names.join())
  })
})
