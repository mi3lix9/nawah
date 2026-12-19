import type { Approval, BotWithStatus, Message as ChatMessage, PersonWithStatus } from "@nawah/contracts"
import { describe, it } from "@effect/vitest"
import { Select as KitSelect, SelectEvents } from "effect/ui/kit"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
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
  questions: null,
  answers: null,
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
          members: { people: [hussein, ali], bots: [bot], guests: [], former: [] },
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

  it.effect("zen: a closed request leaves the timeline before approvals.get answers", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withBody(hussein, "Denied"))
      s.expect(unknownGroup).toBeAbsent()
      s.expect(allow).toBeAbsent()
    }),
  )

  it.effect("zen: someone else no longer sees a closed request", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withBody(ali, "Always allowed"))
      s.expect(unknownGroup).toBeAbsent()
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

  it.effect("zen: once decided, the card leaves the timeline", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = signedInAs(hussein)
      const allowed = { ...approval, state: "allowed", decidedBy: "p_hussein" } as unknown as Approval
      ackComposers(s, {
        ...m,
        store: { ...m.store, approvals: { a1: allowed }, messages: { c1: [{ ...card, body: "Always allowed" }] } },
      })
      s.expect(group).toBeAbsent()
    }),
  )
})

describe("Zen bot turn", () => {
  const reply = { ...card, id: "r1", kind: "bot-reply", body: "", ref: null, streaming: true } as unknown as ChatMessage
  const working = (steps: ReadonlyArray<{ kind: string; title: string; detail: null }>, m: ChatMessage): Model => {
    const base = signedInAs(hussein)
    return {
      ...base,
      store: { ...base.store, approvals: {}, messages: { c1: [m] }, steps: { [m.id]: steps } as never },
    }
  }

  it.effect("while working, one status line shows the latest step, not a bubble or a steps chip", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, working([{ kind: "command", title: "Ran gh pr view 2478", detail: null }], reply))
      s.expect(HtmlLocator.role("status")).toHaveText(/Ran gh pr view 2478/)
      s.expect(Locator.text("step")).toBeAbsent()
    }),
  )

  it.effect("before any step, it says Thinking", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, working([], reply))
      s.expect(HtmlLocator.role("status")).toHaveText(/Thinking/)
    }),
  )

  it.effect("a finished reply has no steps chip under it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const done = { ...reply, body: "Done.", streaming: false, replyCount: 3 } as unknown as ChatMessage
      ackComposers(s, working([{ kind: "command", title: "Ran x", detail: null }], done))
      s.expect(Locator.text("Done.")).toExist()
      s.expect(Locator.text("step")).toBeAbsent()
    }),
  )
})

describe("Zen to-do list", () => {
  it.effect("the working line shows progress and the running item instead of the latest step", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const base = signedInAs(hussein)
      const reply = {
        ...card,
        id: "r1",
        kind: "bot-reply",
        body: "",
        ref: null,
        streaming: true,
      } as unknown as ChatMessage
      const item = (text: string, status: string) => ({ text, status })
      ackComposers(s, {
        ...base,
        store: {
          ...base.store,
          approvals: {},
          messages: { c1: [reply] },
          steps: { r1: [{ kind: "command", title: "Ran gh pr view", detail: null }] } as never,
          todos: {
            r1: [
              item("Read the code", "completed"),
              item("Plan", "completed"),
              item("Run the tests", "running"),
              item("Fix", "pending"),
              item("Answer", "pending"),
            ],
          } as never,
        },
      })
      s.expect(HtmlLocator.role("status")).toHaveText(/2 of 5/)
      s.expect(HtmlLocator.role("status")).toHaveText(/Run the tests/)
      s.expect(Locator.text("Ran gh pr view")).toBeAbsent()
      s.expect(HtmlLocator.role("list", { name: "To-do list" })).toExist()
    }),
  )
})

describe("Question card", () => {
  const questions = [
    {
      id: "scope",
      header: "Scope",
      question: "Where should I change it?",
      options: [
        { label: "Web only", description: "apps/web", value: "web" },
        { label: "Everywhere", description: "every app", value: null },
      ],
      multiSelect: false,
      allowCustomAnswer: true,
    },
    {
      id: "checks",
      header: "Checks",
      question: "Which checks?",
      options: [
        { label: "Tests", description: "", value: "test" },
        { label: "Lint", description: "", value: "lint" },
      ],
      multiSelect: true,
      allowCustomAnswer: false,
    },
  ]
  const asking = { ...approval, tool: "question", summary: "Where should I change it?", detail: null, questions }
  const withQuestion = (me: PersonWithStatus, a: unknown = asking): Model => {
    const m = signedInAs(me)
    return { ...m, store: { ...m.store, approvals: { a1: a as Approval } } }
  }
  const submit = HtmlLocator.role("button", { name: "Send answers" })

  it.effect("the owner picks options; Send is enabled once every question is answered", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withQuestion(hussein))
      s.expect(Locator.text("Scope")).toExist()
      s.expect(Locator.text("apps/web")).toExist()
      s.expect(submit).toBeDisabled()
      s.click(HtmlLocator.role("radio", { name: /^Everywhere/ }))
      s.expect(HtmlLocator.role("radio", { name: /^Everywhere/ })).toHaveAttribute("aria-checked", "true")
      s.expect(submit).toBeDisabled()
      s.click(HtmlLocator.role("checkbox", { name: /^Tests/ }))
      s.click(HtmlLocator.role("checkbox", { name: /^Lint/ }))
      s.expect(submit).toBeDisabled(false)
      s.click(submit)
        .expectExact(C.Answer.make({ approvalId: "a1", answers: { scope: "Everywhere", checks: ["test", "lint"] } }))
        .resolve(C.Answer, Message.Ignored())
    }),
  )

  it.effect("free text answers a question that allows it, and unchecking empties a multi-select", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withQuestion(hussein))
      s.click(HtmlLocator.role("radio", { name: /^Web only/ }))
      s.type(HtmlLocator.role("textbox", { name: "Your own answer" }), "Only the docs")
      s.expect(HtmlLocator.role("radio", { name: /^Web only/ })).toHaveAttribute("aria-checked", "false")
      s.click(HtmlLocator.role("checkbox", { name: /^Lint/ }))
      s.click(HtmlLocator.role("checkbox", { name: /^Lint/ }))
      s.expect(submit).toBeDisabled()
      s.click(HtmlLocator.role("checkbox", { name: /^Tests/ }))
      s.click(submit)
        .expectExact(C.Answer.make({ approvalId: "a1", answers: { scope: "Only the docs", checks: ["test"] } }))
        .resolve(C.Answer, Message.Ignored())
    }),
  )

  it.effect("someone else sees no inputs and who it waits for", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withQuestion(ali))
      s.expect(HtmlLocator.role("radio", { name: /^Web only/ })).toBeAbsent()
      s.expect(HtmlLocator.role("textbox", { name: "Your own answer" })).toBeAbsent()
      s.expect(submit).toBeAbsent()
      s.expect(HtmlLocator.role("group", { name: /^Approval:/ })).toHaveText(/Waiting for Hussein/)
    }),
  )

  it.effect("someone else, with only the card message, sees a question that waits for the owner", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const m = signedInAs(ali)
      ackComposers(s, {
        ...m,
        store: { ...m.store, approvals: {}, messages: { c1: [{ ...card, body: "Asks a question" }] } },
      })
      s.expect(HtmlLocator.role("group", { name: /^Approval:/ })).toHaveText(/Reviewer.+asked.+Hussein.+a question/)
      s.expect(HtmlLocator.role("group", { name: /^Approval:/ })).toHaveText(/Waiting for Hussein/)
    }),
  )

  it.effect("an answered question leaves the chat", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withQuestion(ali, { ...asking, state: "allowed", answers: { scope: "web", checks: ["test"] } }))
      s.expect(Locator.text("Where should I change it?")).toBeAbsent()
      const m = signedInAs(ali)
      ackComposers(s, { ...m, store: { ...m.store, approvals: {}, messages: { c1: [{ ...card, body: "Answered" }] } } })
      s.expect(HtmlLocator.role("group", { name: /^Approval:/ })).toBeAbsent()
    }),
  )
})

describe("New Bot: permissions and model", () => {
  const models = [
    {
      selection: { instanceId: "claudeAgent", model: "opus" },
      label: "Claude Opus",
      provider: "Claude",
      runtimeModes: ["approval-required", "auto-accept-edits", "auto", "full-access"],
    },
    {
      selection: { instanceId: "codex", model: "sol" },
      label: "GPT Sol",
      provider: "Codex",
      runtimeModes: ["approval-required", "auto-accept-edits", "full-access"],
    },
  ]
  const creating = (): Model => {
    const m = signedInAs(hussein)
    return {
      ...m,
      route: AppRoute.Home(),
      store: {
        ...m.store,
        connectors: [{ id: "k1", name: "laptop", online: true } as never],
        projects: { k1: [{ id: "pr1", name: "nawah", path: "~/nawah" } as never] },
        models: { k1: models } as never,
      },
      ui: {
        ...m.ui,
        newOpen: true,
        newKind: "bot",
        bot: {
          ...m.ui.bot,
          template: "blank",
          connectorId: "k1",
          projectId: "pr1",
          handle: "atlas",
          displayName: "Atlas",
        },
      },
    }
  }
  const auto = HtmlLocator.role("radio", { name: "Auto" })
  const noAuto = Locator.text("Codex has no Auto mode; this Bot runs with Full access.")

  it.effect("defaults to Auto with the project's model and sends both", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      s.given(creating())
      s.expect(auto).toHaveAttribute("aria-checked", "true")
      s.expect(Locator.text("Works on its own and asks you only when a step looks risky.")).toExist()
      s.click(HtmlLocator.role("button", { name: "Create Bot" }))
        .expectExact(
          C.CreateBot.make({
            connectorId: "k1",
            projectId: "pr1",
            handle: "atlas",
            displayName: "Atlas",
            replyIn: "mention",
            chatMode: "threads",
            soul: "",
            instructions: "",
            runtimeMode: "auto",
            model: null,
          }),
        )
        .resolve(C.CreateBot, Message.Ignored())
    }),
  )

  it.effect("a model whose provider has no Auto says the Bot runs with Full access", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      s.given(creating())
      s.expect(noAuto).toBeAbsent()
      // The kit Select owns the keyboard and the list (its own test plays them); the App stores what it picks.
      s.expect(HtmlLocator.role("combobox", { name: "Model" })).toHaveText(/Project default/)
      s.childEmit(KitSelect, "bot.model", SelectEvents.Picked({ value: "codex/sol", reason: "item-press" }))
      s.expect(HtmlLocator.role("combobox", { name: "Model" })).toHaveText(/GPT Sol/)
      s.expect(noAuto).toExist()
      s.click(HtmlLocator.role("radio", { name: "Ask" }))
      s.expect(noAuto).toBeAbsent()
      s.click(HtmlLocator.role("button", { name: "Create Bot" }))
        .expectExact(
          C.CreateBot.make({
            connectorId: "k1",
            projectId: "pr1",
            handle: "atlas",
            displayName: "Atlas",
            replyIn: "mention",
            chatMode: "threads",
            soul: "",
            instructions: "",
            runtimeMode: "approval-required",
            model: { instanceId: "codex", model: "sol" },
          }),
        )
        .resolve(C.CreateBot, Message.Ignored())
    }),
  )

  it.effect("Bot settings show the Bot's mode and save a change", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route: AppRoute.Home() })
      const m = creating()
      const atlas = {
        bot: {
          id: "b1",
          ownerId: "p_hussein",
          connectorId: "k1",
          displayName: "Atlas",
          replyIn: "mention",
          runtimeMode: "auto-accept-edits",
          model: null,
          photoUpdatedAt: null,
        },
        status: { botId: "b1", state: "idle", detail: null },
      } as never
      const sheet = {
        _tag: "BotSettings",
        botId: "b1",
        displayName: "Atlas",
        replyIn: "mention",
        chatMode: "threads",
        guestAccess: "off",
        runtimeMode: "auto-accept-edits",
        model: null,
      }
      s.given({ ...m, store: { ...m.store, bots: [atlas] }, ui: { ...m.ui, newOpen: false, sheet: sheet as never } })
      s.expect(HtmlLocator.role("radio", { name: "Accept edits" })).toHaveAttribute("aria-checked", "true")
      s.click(HtmlLocator.role("radio", { name: "Full access" }))
      s.click(HtmlLocator.role("button", { name: "Save" }))
        .expectExact(
          C.UpdateBot.make({
            botId: "b1",
            displayName: "Atlas",
            replyIn: "mention",
            chatMode: "threads",
            guestAccess: "off",
            runtimeMode: "full-access",
            model: null,
          }),
        )
        .resolve(C.UpdateBot, Message.Ignored())
    }),
  )
})
