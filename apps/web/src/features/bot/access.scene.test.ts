// Bot access and Bots on people's computers on the web (SPEC permissions §C, §D).
import { BOT_TEMPLATES, DEFAULT_LEVEL_CAPS, type PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"

const person = (id: string, name: string): PersonWithStatus =>
  ({
    person: { id, handle: id, displayName: name, avatarColor: "#0f766e", photoUpdatedAt: null, createdAt: 0 },
    status: { presence: "online", dnd: false, custom: null },
  }) as never

const hussein = person("p_hussein", "Hussein Al-Hakim")
const props = { sessionId: "s1", theme: "system", listWidth: 340, windowWidth: 1400, mobile: false, t3: false } as const

const atlasBot = {
  id: "b1",
  ownerId: "p_hussein",
  handle: "atlas",
  connectorId: "k1",
  displayName: "Atlas",
  replyIn: "mention",
  chatMode: "threads",
  guestAccess: "off",
  useAccess: "members",
  chatAccess: "owner",
  levelCaps: DEFAULT_LEVEL_CAPS,
  paused: false,
  soul: "",
  instructions: "",
  recipeVersion: 0,
  runsOn: "owner",
  runtimeMode: "auto",
  model: null,
  photoUpdatedAt: null,
}

const base = (): Model => {
  const m = initialModel({ ...props, route: AppRoute.Home() })
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: {
      ...m.store,
      me: hussein,
      connectors: [{ id: "k1", name: "laptop", online: true, capabilities: ["bot-recipes"] } as never],
      projects: { k1: [{ id: "pr1", name: "nawah", path: "~/nawah" } as never] },
      models: { k1: [] },
      bots: [{ bot: atlasBot, status: { botId: "b1", state: "idle", detail: null } } as never],
    },
  }
}

const settings = (tab: "general" | "recipe" | "access" | "activity"): Model => {
  const m = base()
  return {
    ...m,
    ui: {
      ...m.ui,
      sheet: {
        _tag: "BotSettings",
        botId: "b1",
        displayName: "Atlas",
        replyIn: "mention",
        chatMode: "threads",
        guestAccess: "off",
        runtimeMode: "auto",
        model: null,
        tab,
      } as never,
    },
  }
}

describe("New Bot starts from a template", () => {
  it.effect("the picker comes first; a template fills the recipe and mode, and Create sends them", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      const m = base()
      s.given({
        ...m,
        ui: {
          ...m.ui,
          newOpen: true,
          newKind: "bot",
          bot: { ...m.ui.bot, connectorId: "k1", projectId: "pr1", handle: "coder", displayName: "Coder" },
        },
      })
      s.expect(HtmlLocator.role("button", { name: "Create Bot" })).toBeAbsent()
      s.click(HtmlLocator.role("button", { name: /^Coder/ }))
      s.expect(HtmlLocator.role("radio", { name: "Accept edits" })).toHaveAttribute("aria-checked", "true")
      const coder = BOT_TEMPLATES.find((x) => x.id === "coder")!
      s.click(HtmlLocator.role("button", { name: "Create Bot" }))
        .expectExact(
          C.CreateBot.make({
            connectorId: "k1",
            projectId: "pr1",
            handle: "coder",
            displayName: "Coder",
            replyIn: "mention",
            chatMode: coder.chatMode,
            soul: coder.soul,
            instructions: coder.instructions,
            runtimeMode: coder.runtimeMode,
            model: null,
          }),
        )
        .resolve(C.CreateBot, Message.Ignored())
    }),
  )
})

describe("Bot settings: Access", () => {
  it.effect("a Who-can-use-it choice saves at once", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      s.given(settings("access"))
      s.click(HtmlLocator.role("radio", { name: "Everyone" }))
        .expectExact(
          C.PatchBot.make({
            botId: "b1",
            displayName: "Atlas",
            replyIn: "mention",
            runtimeMode: "auto",
            model: null,
            chatAccess: "everyone",
          }),
        )
        .resolve(C.PatchBot, Message.Ignored())
      s.expect(HtmlLocator.role("radio", { name: "Everyone" })).toHaveAttribute("aria-checked", "true")
    }),
  )

  it.effect("Where it runs is three cards", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      s.given(settings("access"))
      s.expect(HtmlLocator.role("radio", { name: /^My computer/ })).toHaveAttribute("aria-checked", "true")
      s.click(HtmlLocator.role("radio", { name: /^Only theirs/ }))
        .expectExact(
          C.PatchBot.make({
            botId: "b1",
            displayName: "Atlas",
            replyIn: "mention",
            runtimeMode: "auto",
            model: null,
            runsOn: "user",
          }),
        )
        .resolve(C.PatchBot, Message.Ignored())
    }),
  )

  it.effect("an open request is answered from the Access tab; Conflict says it was answered already", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      const m = settings("access")
      s.given({
        ...m,
        store: {
          ...m.store,
          botRequests: [
            {
              id: "br1",
              botId: "b1",
              personId: "p_omar",
              personName: "Omar",
              conversationId: "c1",
              triggerMessageId: "m1",
              state: "open",
              createdAt: 0,
              decidedAt: null,
            } as never,
          ],
        },
      })
      s.click(HtmlLocator.role("button", { name: "Allow once" }))
        .expectExact(C.AnswerRequest.make({ requestId: "br1", answer: "once" }))
        .resolve(C.AnswerRequest, Message.StaleRequest({ requestId: "br1" }))
      s.expectExact(C.ExpireToast, C.LoadRequests)
      s.expect(Locator.text("Already answered")).toExist()
      s.resolve(C.LoadRequests, Message.LoadedRequests({ requests: [] }))
      s.expect(HtmlLocator.role("button", { name: "Allow once" })).toBeAbsent()
      s.resolve(C.ExpireToast, Message.ClearedToast({ id: 1 }))
    }),
  )
})

describe("Run on my computer", () => {
  it.effect("someone else's Bot: pick my computer and save", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      const m = base()
      const theirs = { ...atlasBot, id: "b2", ownerId: "p_ali", handle: "rev", runsOn: "user-then-owner" }
      s.given({
        ...m,
        store: {
          ...m.store,
          bots: [],
          runners: { b2: null },
          conversations: {
            c2: {
              conversation: { id: "c2", kind: "room", roomId: "r1", groupId: "g1", botId: null, createdAt: 0 },
              members: {
                people: [hussein],
                bots: [{ bot: theirs, status: { botId: "b2", state: "idle", detail: null } }],
                guests: [],
              },
              lastReadSeq: 0,
            } as never,
          },
        },
        ui: { ...m.ui, sheet: { _tag: "Profile", id: "b2" } as never },
      })
      s.click(HtmlLocator.role("button", { name: "Set up" }))
      s.expect(HtmlLocator.role("radio", { name: "laptop" })).toHaveAttribute("aria-checked", "true")
      s.click(HtmlLocator.role("button", { name: "Run on this computer" }))
        .expectExact(
          C.SetRunner.make({
            botId: "b2",
            connectorId: "k1",
            projectId: null,
            model: null,
            runtimeMode: "auto",
            toast: "\u2068@rev\u2069 runs on \u2068laptop\u2069",
          }),
        )
        .resolve(C.SetRunner, Message.Ignored())
    }),
  )
})
