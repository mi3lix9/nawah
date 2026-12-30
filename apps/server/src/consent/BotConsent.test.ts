import { it } from "@effect/vitest"
import {
  CONSENT_REF,
  type AutomationDraft,
  type ConsentTarget,
  type GroupId,
  type Message,
  type Person,
  type TurnId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { botWorld, everything, turnStates, until, waitFor } from "../../test/bots.ts"
import { done, item, outcome, summaryWorld, t3Of, tool } from "../../test/summaries.ts"
import { benBot, teamWorld } from "../../test/teams.ts"
import { flush, makeAdmin, makeTestApp, person, send } from "../../test/support.ts"
import { schedulerRound } from "../automations/AutomationScheduler.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { Bot } from "../bots/Bot.ts"
import { LEFT_OUT } from "../bots/prompt.ts"
import { BotService } from "../bots/BotService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { MessageService } from "../messages/MessageService.ts"
import { PinService } from "../messages/PinService.ts"
import { readingRound } from "../summaries/ReadingScheduler.ts"
import { BotConsent } from "./BotConsent.ts"

const sql = Effect.service(SqlClient.SqlClient)
type World = Effect.Success<ReturnType<typeof botWorld>>

const allow = (who: Pick<Person, "id">, target: ConsentTarget, companies: ReadonlyArray<string>, yes = true) =>
  Effect.flatMap(BotConsent, (consent) => consent.set(who.id, target, companies, yes))
const code = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.flip(self).pipe(Effect.map((e) => (e as { code?: string }).code ?? (e as { _tag?: string })._tag))
const companyOf = (w: Pick<World, "owner">) => `owner:${w.owner.id}`

/** An entity round trip returns after everything sent to the Bot before was handled. */
const settle = (botId: World["bot"]["id"]) =>
  Effect.flatMap(Bot.client, (client) =>
    client(botId).TurnEvent({ event: { _tag: "Text", turnId: "t_none" as TurnId, text: "" } }),
  ).pipe(Effect.orDie, Effect.andThen(flush))

const startsAre = (w: Pick<World, "fake">, n: number) =>
  until(
    () => w.fake.starts().length,
    (k) => k === n,
  )
const finish = (w: Pick<World, "fake" | "bot">, text = "ok") =>
  Effect.gen(function* () {
    yield* w.fake.emit(w.bot.id, done(text))
    yield* waitFor(turnStates(w.bot.id), (s) => s.every((x) => x !== "running" && x !== "starting"))
  })

/** Ann's Bot in a room with Ben and Cat, whom nobody asked yet. */
const roomWorld = (replyIn: "mention" | "mention-or-reply" = "mention") =>
  Effect.gen(function* () {
    const w = yield* botWorld(replyIn)
    const groups = yield* GroupService
    const [ben, cat] = [yield* person("ben"), yield* person("cat")]
    const { group, room } = yield* groups.create(w.owner.id, "Team", "general", [ben.id, cat.id])
    yield* groups.addBot(w.owner.id, group.id, w.bot.id)
    yield* (yield* sql)`UPDATE bots SET use_access = 'members' WHERE id = ${w.bot.id}`
    const target = { _tag: "group", groupId: group.id as GroupId } as const
    return { ...w, ben, cat, group, room, cid: room.conversationId, target, company: companyOf(w) }
  })

/** Nothing the computer was ever sent holds these words. */
const neverSent = (w: Pick<World, "fake">, words: string) =>
  expect(JSON.stringify(w.fake.commands)).not.toContain(words)

const AskedApp = makeTestApp(PhotoStore.layerMemory, { consent: "asked" })

it.layer(AskedApp, { timeout: 240_000 })("Bot consent", (it) => {
  it.effect("a Bot Chat: refused before the first message, sent after Allow, refused again once taken back", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const ben = yield* person("ben")
      yield* (yield* BotService).update(w.owner.id, w.bot.id, { chatAccess: "everyone" })
      const chat = yield* (yield* BotService).openChat(ben.id, w.bot.id)
      const target = { _tag: "bot", botId: w.bot.id } as const
      expect(yield* code(send(ben.id, chat.id, "SECRET one"))).toBe("bot-consent")
      expect(yield* everything(ben, chat.id)).toEqual([])
      // Not now is a no as well.
      yield* allow(ben, target, [companyOf(w)], false)
      expect(yield* code(send(ben.id, chat.id, "SECRET two"))).toBe("bot-consent")

      const mine = yield* allow(ben, target, [companyOf(w)])
      expect(mine).toMatchObject([
        { target, name: "Pony", ownerName: "ann", company: { key: companyOf(w), name: null }, allowed: true },
      ])
      yield* send(ben.id, chat.id, "hello")
      yield* startsAre(w, 1)
      expect(w.fake.starts()[0]!.text).toContain("ben: hello")
      yield* finish(w)

      yield* allow(ben, target, [companyOf(w)], false)
      expect(yield* code(send(ben.id, chat.id, "SECRET three"))).toBe("bot-consent")
      yield* settle(w.bot.id)
      neverSent(w, "SECRET")
    }),
  )

  it.effect("the owner is never asked", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      yield* send(w.owner.id, w.chat.id, "mine")
      yield* startsAre(w, 1)
      expect(yield* outcome(allow(w.owner, { _tag: "bot", botId: w.bot.id }, [companyOf(w)]))).toBe("NotFound")
    }),
  )

  it.effect("forwarding into a Bot Chat is refused too, and posts nothing", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const [ben, cat] = [yield* person("ben"), yield* person("cat")]
      yield* (yield* BotService).update(w.owner.id, w.bot.id, { chatAccess: "everyone" })
      const chat = yield* (yield* BotService).openChat(ben.id, w.bot.id)
      const other = yield* (yield* ConversationService).openChat(ben.id, cat.id)
      const m = yield* send(ben.id, other.id, "SECRET plan")
      const messages = yield* MessageService
      expect(yield* code(messages.forward(ben.id, [m.id], chat.id, false, "fwd-00001"))).toBe("bot-consent")
      expect(yield* everything(ben, chat.id)).toEqual([])
      yield* settle(w.bot.id)
      neverSent(w, "SECRET")
    }),
  )

  it.effect("a room: a mention is refused until the Group's question is allowed; talk between people goes on", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* send(w.ben.id, w.cid, "SECRET between us")
      expect(yield* code(send(w.ben.id, w.cid, `@${w.bot.handle} SECRET ask`))).toBe("bot-consent")
      // Allowing the Bot itself is another question: it says nothing about the Group.
      yield* allow(w.ben, { _tag: "bot", botId: w.bot.id }, [w.company])
      expect(yield* code(send(w.ben.id, w.cid, `@${w.bot.handle} SECRET again`))).toBe("bot-consent")
      yield* settle(w.bot.id)
      expect(w.fake.starts()).toEqual([])

      yield* allow(w.ben, w.target, [w.company])
      yield* send(w.ben.id, w.cid, `@${w.bot.handle} hello`)
      yield* startsAre(w, 1)
    }),
  )

  it.effect("context, pins and the T3 title leave out whoever hasn't allowed it, and the Bot is told so", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* allow(w.ben, w.target, [w.company])
      yield* allow(w.cat, w.target, [w.company], false)
      yield* send(w.ben.id, w.cid, "ben says fine")
      const pinned = yield* send(w.cat.id, w.cid, "SECRET pinned")
      yield* (yield* PinService).pin(w.owner.id, pinned.id, true, true, false)
      const root = yield* send(w.cat.id, w.cid, "SECRET root")
      yield* send(w.owner.id, w.cid, `@${w.bot.handle} what's new?`)
      yield* startsAre(w, 1)
      const first = w.fake.starts()[0]!
      expect(first.text).toContain("ben: ben says fine")
      expect(first.text).toContain(LEFT_OUT)
      yield* finish(w)
      // In a Thread whose root they wrote: the root is in neither the context nor the title.
      yield* send(w.owner.id, w.cid, `@${w.bot.handle} and here?`, { threadRootId: root.id })
      yield* startsAre(w, 2)
      expect(w.fake.starts()[1]!.text).toContain("and here?")
      neverSent(w, "SECRET")
    }),
  )

  it.effect("a guest Bot asks for itself, and doesn't see a quote of someone who hasn't allowed it", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      yield* (yield* BotService).update(w.owner.id, w.bot.id, { guestAccess: "everyone" })
      const [ben, cat] = [yield* person("ben"), yield* person("cat")]
      const chat = yield* (yield* ConversationService).openChat(ben.id, cat.id)
      const quoted = yield* send(ben.id, chat.id, "SECRET quoted")
      yield* send(cat.id, chat.id, "hi")
      expect(yield* code(send(cat.id, chat.id, `@${w.bot.handle} sum up`))).toBe("bot-consent")
      yield* allow(cat, { _tag: "bot", botId: w.bot.id }, [companyOf(w)])
      yield* send(cat.id, chat.id, `@${w.bot.handle} sum up`, { replyToId: quoted.id })
      yield* startsAre(w, 1)
      neverSent(w, "SECRET")
    }),
  )

  it.effect("a reply in the Bot's Thread is posted; the Bot takes no turn and says so once", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld("mention-or-reply")
      const root = yield* send(w.owner.id, w.cid, `@${w.bot.handle} start`)
      yield* startsAre(w, 1)
      yield* finish(w)
      yield* send(w.ben.id, w.cid, "SECRET reply", { threadRootId: root.id })
      yield* send(w.ben.id, w.cid, "SECRET more", { threadRootId: root.id })
      yield* settle(w.bot.id)
      const all = yield* waitFor(everything(w.ben, w.cid), (ms) => ms.some((m) => m.ref?.startsWith(CONSENT_REF)))
      expect(all.filter((m) => m.body.startsWith("SECRET"))).toHaveLength(2)
      expect(all.filter((m) => m.ref === `${CONSENT_REF}${w.ben.id}`)).toHaveLength(1)
      expect(w.fake.starts()).toHaveLength(1)
      neverSent(w, "SECRET")
    }),
  )

  it.effect("a turn that waits while consent is taken back never starts", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* allow(w.ben, w.target, [w.company])
      yield* send(w.owner.id, w.cid, `@${w.bot.handle} long job`)
      yield* startsAre(w, 1)
      yield* send(w.ben.id, w.cid, `@${w.bot.handle} SECRET waits`)
      yield* waitFor(turnStates(w.bot.id), (s) => s.length === 2)
      yield* allow(w.ben, w.target, [w.company], false)
      yield* finish(w)
      yield* waitFor(turnStates(w.bot.id), (s) => s[1] === "stopped")
      neverSent(w, "SECRET")
    }),
  )

  it.effect(
    "taking it back ends the T3 threads that hold their words; the next turn starts a new one without them",
    () =>
      Effect.gen(function* () {
        const w = yield* roomWorld()
        yield* allow(w.ben, w.target, [w.company])
        const root = yield* send(w.ben.id, w.cid, `@${w.bot.handle} WORDS of ben`)
        yield* startsAre(w, 1)
        yield* finish(w)
        yield* allow(w.ben, w.target, [w.company], false)
        yield* send(w.owner.id, w.cid, `@${w.bot.handle} go on`, { threadRootId: root.id })
        yield* startsAre(w, 2)
        const next = w.fake.starts()[1]!
        expect(next.t3ThreadId).toBeNull()
        expect(JSON.stringify(next)).not.toContain("WORDS")
      }),
  )

  it.effect("another AI company asks again, and no T3 thread goes on there", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* allow(w.ben, w.target, [w.company])
      const root = yield* send(w.ben.id, w.cid, `@${w.bot.handle} WORDS of ben`)
      yield* startsAre(w, 1)
      yield* finish(w)
      const bot = yield* (yield* BotService).update(w.owner.id, w.bot.id, {
        model: { instanceId: "codex", model: "gpt-5" },
      })
      expect(bot.aiCompany).toEqual({ key: "openai", name: "OpenAI" })
      expect(yield* code(send(w.ben.id, w.cid, `@${w.bot.handle} SECRET`))).toBe("bot-consent")
      // An answer for the company that is gone counts for nothing, and can't be given any more.
      expect(yield* code(allow(w.ben, w.target, [w.company]))).toBe("bot-consent-changed")
      yield* send(w.owner.id, w.cid, `@${w.bot.handle} go on`, { threadRootId: root.id })
      yield* startsAre(w, 2)
      expect(w.fake.starts()[1]!.t3ThreadId).toBeNull()
      expect(JSON.stringify(w.fake.starts()[1])).not.toContain("WORDS")
      // The same model again, or a new one of the same company, asks nobody.
      yield* allow(w.ben, w.target, ["openai"])
      yield* (yield* BotService).update(w.owner.id, w.bot.id, { model: { instanceId: "codex", model: "gpt-5-mini" } })
      yield* send(w.ben.id, w.cid, "ok")
      neverSent(w, "SECRET")
    }),
  )

  it.effect("a provider of the owner's own has T3's name, asked of the computer", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const bots = yield* BotService
      const custom = yield* bots.update(w.owner.id, w.bot.id, { model: { instanceId: "work", model: "m" } })
      // This computer doesn't list it: its id, until it does.
      expect(custom.aiCompany).toEqual({ key: "custom:work", name: "work" })
      w.fake.config.instance = { id: "work", name: "Work Gateway" }
      yield* (yield* BotConsent).nameProviders(w.connectorId)
      const [named] = yield* bots.list(w.owner.id)
      expect(named!.bot.aiCompany).toEqual({ key: "custom:work gateway", name: "Work Gateway" })
      // Known at once where the computer lists it.
      const again = yield* bots.update(w.owner.id, w.bot.id, { model: { instanceId: "work", model: "n" } })
      expect(again.aiCompany).toEqual(named!.bot.aiCompany)
    }),
  )

  it.effect("tools leave out their messages, quotes, previews and pin notices at any depth", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* allow(w.ben, w.target, [w.company])
      const secret = yield* send(w.cat.id, w.cid, "SECRET cat words")
      yield* send(w.ben.id, w.cid, "ben quotes", { replyToId: secret.id })
      yield* send(w.ben.id, w.cid, "answer", { threadRootId: secret.id })
      yield* (yield* PinService).pin(w.owner.id, secret.id, true, true, false)
      yield* makeAdmin(w.group.id, w.bot.id)
      yield* send(w.owner.id, w.cid, `@${w.bot.handle} look`)
      yield* startsAre(w, 1)
      const t3 = yield* t3Of(w.fake.starts()[0]!.turnId)
      const ask = (name: string, args: unknown = {}) => tool(w.token, t3, name, args)
      const at = { conversationId: w.cid, limit: 50 }
      const list = yield* ask("messages_list", { ...at, beforeSeq: null })
      expect(list.isError).toBe(false)
      expect(list.text).toContain("ben quotes")
      expect(JSON.parse(list.text)).toMatchObject({ leftOut: 2 })
      const answers = [
        list,
        yield* ask("messages_search", { ...at, query: "SECRET" }),
        yield* ask("threads_list", { rootMessageId: secret.id, beforeSeq: null, limit: 50 }),
        yield* ask("threads_inConversation", { ...at, closed: false, subscribed: false, before: null }),
        yield* ask("home_list"),
        yield* ask("messages_react", { messageId: secret.id, emoji: "👍", on: true }),
        yield* ask("pin_message", { messageId: secret.id }),
      ]
      for (const a of answers) {
        expect(a.isError, a.text).toBe(false)
        expect(a.text).not.toContain("SECRET")
      }
      expect(answers[2]!.text).toContain("answer")
    }),
  )

  it.effect("summaries are made of the messages that may be read, and a private question needs consent", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const target = { _tag: "group", groupId: w.group.id } as const
      for (let i = 0; i < 12; i++) yield* w.say(w.ben, `SECRET ${i}`)
      yield* TestClock.adjust("11 minutes")
      yield* readingRound
      // Not even due: nothing there may be read.
      expect(yield* w.sql`SELECT 1 FROM readings WHERE group_id = ${w.group.id}`).toEqual([])
      expect(yield* code(w.askAs(w.benRpc, "SECRET question"))).toBe("bot-consent")

      const mine: Array<Message> = []
      for (let i = 0; i < 10; i++) mine.push(yield* w.say(w.ann, `ann ${i}`))
      const read = yield* w.read
      expect(read.text).toContain("ann 3")
      yield* w.publish({ items: [item([mine[0]!.id], { kind: "needs", title: "Open of ann" })] })

      // An open item made of someone's words goes with their consent.
      yield* allow(w.ben, target, [companyOf(w)])
      const theirs = yield* w.say(w.ben, "please review")
      yield* w.talk(10)
      yield* w.reading([item([theirs.id], { kind: "needs", title: "SECRET item" })])
      yield* allow(w.ben, target, [companyOf(w)], false)
      for (let i = 0; i < 10; i++) yield* w.say(w.ann, `later ${i}`)
      const after = yield* w.read
      expect(after.text).toContain("Open of ann")
      expect(after.text).not.toContain("SECRET")
      expect(after.text).not.toContain("please review")
    }),
  )

  it.effect("automations: a run woken by a message that may not be read is skipped, with the reason", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      const automations = yield* AutomationService
      const event = (
        name: string,
        when: Partial<Extract<AutomationDraft["when"], { _tag: "event" }>>,
      ): AutomationDraft => ({
        name,
        enabled: true,
        when: {
          _tag: "event",
          event: "new-message",
          groupId: w.group.id,
          roomId: null,
          ...when,
        } as AutomationDraft["when"],
        prompt: "React",
        target: { _tag: "bot-chat" },
        activeHours: null,
        timeZone: "UTC",
        thread: "fresh",
        skipIfNothingNew: false,
      })
      const a = yield* automations.save(w.owner.id, w.bot.id, null, event("On message", {}))
      const quiet = yield* automations.save(
        w.owner.id,
        w.bot.id,
        null,
        event("No reply", { event: "no-reply", idleMinutes: 5 }),
      )
      yield* TestClock.adjust("1 second")
      yield* send(w.ben.id, w.cid, "SECRET news")
      yield* TestClock.adjust("10 minutes")
      yield* schedulerRound
      const db = yield* sql
      for (const id of [a.id, quiet.id]) {
        const runs = yield* waitFor(
          db<{ outcome: string; summary: string; payload: string | null }>`
            SELECT outcome, summary, payload FROM automation_runs WHERE automation_id = ${id}`,
          (r) => r.length === 1,
        )
        expect(runs[0]).toMatchObject({ outcome: "skipped", payload: null })
        expect(runs[0]!.summary).toContain("hasn't allowed")
      }
      yield* settle(w.bot.id)
      neverSent(w, "SECRET")
    }),
  )

  it.effect("automations: consent taken back while a run waits takes its payload away", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* allow(w.ben, w.target, [w.company])
      const automations = yield* AutomationService
      yield* automations.save(w.owner.id, w.bot.id, null, {
        name: "On message",
        enabled: true,
        when: { _tag: "event", event: "new-message", groupId: w.group.id, roomId: null },
        prompt: "React",
        target: { _tag: "bot-chat" },
        activeHours: null,
        timeZone: "UTC",
        thread: "fresh",
        skipIfNothingNew: false,
      })
      yield* send(w.owner.id, w.chat.id, "long job")
      yield* startsAre(w, 1)
      yield* send(w.ben.id, w.cid, "SECRET news")
      yield* waitFor(turnStates(w.bot.id), (s) => s.length === 2)
      yield* allow(w.ben, w.target, [w.company], false)
      yield* w.fake.emit(w.bot.id, done("ok"))
      yield* startsAre(w, 2)
      expect(w.fake.starts()[1]!.text).toContain("React")
      neverSent(w, "SECRET")
    }),
  )

  it.effect("a team step asks for the starter's consent to that Bot's company", () =>
    Effect.gen(function* () {
      const w = yield* teamWorld
      const other = yield* benBot(w)
      const cat = yield* person("cat")
      const groups = yield* GroupService
      const invite = yield* groups.createInvite(w.owner.id, w.group.id, 3_600_000, null)
      yield* groups.join(cat.id, invite.code)
      yield* (yield* sql)`UPDATE bots SET ask_access = 'group' WHERE id = ${other.bot.id}`
      yield* allow(cat, { _tag: "group", groupId: w.group.id }, [companyOf(w)])
      yield* send(cat.id, w.cid, `@${w.a.handle} SECRET task`)
      yield* startsAre(w, 1)
      yield* w.fake.emit(w.a.id, done(`@${other.bot.handle} please do it`))
      yield* waitFor(everything(cat, w.cid), (ms) => ms.some((m) => m.ref === `${CONSENT_REF}${cat.id}`))
      expect(other.fake.starts()).toEqual([])
    }),
  )

  it.effect("deny: a Group I'm not in, a Bot I can't see, and nobody else's answers", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      const eve = yield* person("eve")
      expect(yield* outcome(allow(eve, w.target, [w.company]))).toBe("NotFound")
      yield* (yield* sql)`UPDATE bots SET kind = 'me' WHERE id = ${w.bot.id}`
      expect(yield* outcome(allow(eve, { _tag: "bot", botId: w.bot.id }, [w.company]))).toBe("NotFound")
      yield* allow(w.ben, w.target, [w.company])
      expect(yield* (yield* BotConsent).list(eve.id)).toEqual([])
      expect(yield* (yield* BotConsent).list(w.cat.id)).toEqual([])
    }),
  )

  it.effect("links: only the owner sets them, only https; everyone sees them with the company", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* (yield* BotService).update(w.owner.id, w.bot.id, { privacyUrl: "https://pony.example/privacy" })
      const seen = yield* (yield* ConversationService).get(w.ben.id, w.cid)
      const bot = seen.members.bots.find((b) => b.bot.id === w.bot.id)!.bot
      expect(bot).toMatchObject({
        ownerName: "ann",
        aiCompany: { key: w.company, name: null },
        privacyUrl: "https://pony.example/privacy",
        websiteUrl: null,
      })
      expect(
        yield* outcome((yield* BotService).update(w.ben.id, w.bot.id, { websiteUrl: "https://evil.example" })),
      ).toBe("Forbidden")
      const back = yield* (yield* BotService).update(w.owner.id, w.bot.id, { privacyUrl: null })
      expect(back.privacyUrl).toBeNull()
    }),
  )
})
