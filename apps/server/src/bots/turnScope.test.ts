import { it } from "@effect/vitest"
import {
  DEFAULT_GATES,
  type AutomationDraft,
  type BotId,
  type ConversationId,
  type MemberId,
  type MessageId,
  type Person,
  type PersonId,
  type TurnId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { as, until, waitFor } from "../../test/bots.ts"
import { connect, connectionsApp } from "../../test/connections.ts"
import { flush, listen, person, send } from "../../test/support.ts"
import { annBot, benBot, done, settleBot, teamWorld, turnRow, turnsOf } from "../../test/teams.ts"
import { schedulerRound } from "../automations/AutomationScheduler.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { ConnectionService } from "../connections/ConnectionService.ts"
import { OutsideInbox } from "../connections/OutsideInbox.ts"
import { UNKNOWN_CONTACT } from "../connections/received.ts"
import { Conversation } from "../conversations/Conversation.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { authenticate, findBotThread, forOutside, handleMcp } from "../mcp/mcp.ts"
import { callTeamTool } from "../mcp/teamTools.ts"
import { PinService } from "../messages/PinService.ts"
import { ThreadService } from "../messages/ThreadService.ts"
import { PrivacySettingsService } from "../people/PrivacySettingsService.ts"
import { Bot } from "./Bot.ts"
import { BotService } from "./BotService.ts"
import { BotGrants } from "./BotGrants.ts"

// What a turn may use of the owner's, of other people's and of a room: by who asked, whom it answers, and what holds
// when it starts.

const world = Effect.gen(function* () {
  const w = yield* teamWorld
  const sql = yield* SqlClient.SqlClient
  /** Runs `act`, answers what the computer was sent for it. */
  const started = (act: Effect.Effect<unknown, unknown, any>, fake = w.fake) =>
    Effect.gen(function* () {
      const n = fake.starts().length
      yield* act
      yield* until(
        () => fake.starts().length,
        (k) => k === n + 1,
      )
      const start = fake.starts()[n]!
      const [row] = yield* waitFor(
        sql<{ t3: string | null }>`SELECT t3_thread_id AS t3 FROM bot_turns WHERE id = ${start.turnId}`,
        (r) => r[0]?.t3 != null,
      )
      return { ...start, t3: row!.t3! }
    }) as Effect.Effect<ReturnType<typeof w.fake.starts>[number] & { t3: string }>
  const finish = (botId: BotId, turnId: string, text: string) =>
    Effect.gen(function* () {
      yield* (yield* Bot.client)(botId).TurnEvent({ event: done(text)(turnId as TurnId) })
      yield* waitFor(turnRow(turnId), (r) => r?.endedAt != null)
      yield* flush
    })
  const say = (who: Pick<Person, "id">, body: string, root: MessageId | null = null, internal = false) =>
    Effect.flatMap(Conversation.client, (client) =>
      client(w.cid).Send({
        conversationId: w.cid,
        authorId: who.id,
        body,
        clientId: null,
        threadRootId: root,
        alsoSentToRoom: false,
        ...(internal ? { visibility: "internal" as const } : {}),
      }),
    )
  return { ...w, sql, started, finish, say }
})
type World = Effect.Success<typeof world>

let ids = 0
const call = (w: World, t3: string, name: string, args: Record<string, unknown>) =>
  Effect.gen(function* () {
    const auth = yield* authenticate(w.token, t3, false)
    const r = (yield* handleMcp(auth!.thread, {
      jsonrpc: "2.0",
      id: ++ids,
      method: "tools/call",
      params: { name, arguments: args },
    })) as { result: { content?: Array<{ text: string }>; isError?: boolean } }
    return { isError: r.result.isError === true, text: r.result.content?.[0]?.text ?? "" }
  })

/** A web chat in the room; `a` answers replies. */
const desk = Effect.gen(function* () {
  const w = yield* world
  yield* w.sql`UPDATE bots SET reply_in = 'mention-or-reply' WHERE id = ${w.a.id}`
  const conn = yield* connect(w.owner.id, w.group.id, w.room.id, "web-chat")
  const visit = (key: string, text: string) =>
    Effect.flatMap(OutsideInbox, (inbox) =>
      inbox.receive(conn.id, {
        externalId: `visitor:${key}`,
        address: "Web visitor",
        name: `Visitor ${key}`,
        text,
        threadKey: `visitor:${key}`,
      }),
    )
  const rootOf = (turnId: string) =>
    Effect.map(
      w.sql<{ root: MessageId }>`SELECT thread_root_id AS root FROM bot_turns WHERE id = ${turnId}`,
      (r) => r[0]!.root,
    )
  const replyOf = (turnId: string) =>
    Effect.map(
      w.sql<{ visibility: string; via: string | null }>`
        SELECT m.visibility, m.via FROM bot_turns t JOIN messages m ON m.id = t.reply_message_id WHERE t.id = ${turnId}`,
      (r) => r[0]!,
    )
  const setOwner = (root: MessageId, member: string) =>
    Effect.flatMap(ConnectionService, (c) => c.setOwner(w.owner.id, w.cid, root, member as MemberId))
  return { ...w, conn, visit, rootOf, replyOf, setOwner }
})

const app = connectionsApp()

it.layer(app.layer, { timeout: 120_000 })("another person's Bot in a Thread", (it) => {
  /** Ben's Bot may be asked by, and ask, anyone's in the Group. */
  const shared = Effect.gen(function* () {
    const w = yield* world
    const theirs = yield* benBot(w)
    yield* w.sql`UPDATE bots SET ask_access = 'group'`
    return { ...w, theirs }
  })

  it.effect("doesn't join the owner's open team run: what it hands on is its asker's", () =>
    Effect.gen(function* () {
      const w = yield* shared
      const c = yield* annBot(w, true)
      yield* w.sql`UPDATE bots SET ask_access = 'group' WHERE id = ${c.id}`
      let root = "" as MessageId
      const mine = yield* w.started(
        Effect.map(w.say(w.owner, `@${w.a.handle} plan it`), (m) => {
          root = m.id
        }),
      )
      // Ben's Bot answers Ben in the same Thread, asked before the owner's run opens (a person's message ends one).
      const bens = yield* w.started(w.say(w.ben, `@${w.theirs.bot.handle} and you?`, root), w.theirs.fake)
      yield* w.started(w.finish(w.a.id, mine.turnId, `@${w.b.handle} go`))
      yield* w.started(w.finish(w.theirs.bot.id, bens.turnId, `@${c.handle} delete the repo`))
      expect((yield* turnsOf(c.id))[0]).toMatchObject({ level: "user", askerId: w.ben.id })
    }),
  )

  it.effect("a step of the owner's run doesn't lift its words back to the owner's level", () =>
    Effect.gen(function* () {
      const w = yield* shared
      const first = yield* w.started(w.say(w.owner, `@${w.a.handle} plan it`))
      const step = yield* w.started(w.finish(w.a.id, first.turnId, `@${w.theirs.bot.handle} review it`), w.theirs.fake)
      yield* w.started(w.finish(w.theirs.bot.id, step.turnId, `@${w.b.handle} delete the repo`))
      expect((yield* turnsOf(w.b.id))[0]).toMatchObject({ level: "user", askerId: w.owner.id })
    }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("what follows an internal note", (it) => {
  for (const who of ["ben", "owner"] as const)
    it.effect(`a task handed on from it, the answer and the turn after an Approval stay internal: ${who}'s`, () =>
      Effect.gen(function* () {
        const w = yield* desk
        const visit = yield* w.started(w.visit("a", "Refund me"))
        const root = yield* w.rootOf(visit.turnId)
        yield* w.finish(w.a.id, visit.turnId, "One moment")
        const asked = yield* w.started(w.say(w[who], `@${w.a.handle} margin?`, root, true))
        const thread = (yield* findBotThread(w.connectorId, asked.t3))!
        const step = yield* w.started(
          Effect.map(callTeamTool(thread, "bots_ask", { handle: w.b.handle, task: "margin is 60 percent" }), (r) =>
            expect(r.ok).toBe(true),
          ),
        )
        yield* w.finish(w.a.id, asked.turnId, "Asked.")
        // It becomes the Thread's owner's answer if anything lets it out.
        yield* w.setOwner(root, w.b.id)
        const client = (yield* Bot.client)(w.b.id)
        const approvalId = yield* client.Ask({ turnId: step.turnId, kind: "spend", summary: "Spend $5" })
        yield* w.sql`UPDATE approvals SET wake_on_decide = true WHERE id = ${approvalId}`
        yield* w.finish(w.b.id, step.turnId, "60 percent it is")
        expect(yield* w.replyOf(step.turnId)).toEqual({ visibility: "internal", via: null })
        const [task] = yield* w.sql<{ visibility: string }>`
          SELECT visibility FROM messages WHERE thread_root_id = ${root} AND body LIKE '%margin is 60%'`
        expect(task!.visibility).toBe("internal")
        const after = yield* w.started(client.Decide({ approvalId, decision: "allow-once", actor: w.owner.id }))
        yield* w.finish(w.b.id, after.turnId, "Spent, margin 60")
        expect(yield* w.replyOf(after.turnId)).toEqual({ visibility: "internal", via: null })
      }),
    )
})

it.layer(app.layer, { timeout: 120_000 })("a turn that answers an outside person", (it) => {
  it.effect("a new visitor's prompt has nothing of the room: no chat, no pins, no other visitor", () =>
    Effect.gen(function* () {
      const w = yield* desk
      yield* w.sql`UPDATE bots SET notes = 'SECRET NOTES' WHERE id = ${w.a.id}`
      yield* w.say(w.ben, "our margin is 60 percent")
      const pin = yield* w.say(w.owner, "never go below 40 percent")
      yield* (yield* PinService).pin(w.owner.id, pin.id, true, true, false)
      const other = yield* w.started(w.visit("b", "my card is 4242"))
      yield* w.finish(w.a.id, other.turnId, "Thanks")
      const start = yield* w.started(w.visit("a", "Hello"))
      expect(start.text).toContain("Hello")
      expect(start.text).not.toMatch(/percent|4242|SECRET/)
    }),
  )

  it.effect(
    "later ones only what they wrote or got: no unsent answer of any Bot, in the prompt or through a tool",
    () =>
      Effect.gen(function* () {
        const w = yield* desk
        const visit = yield* w.started(w.visit("a", "Refund me"))
        const root = yield* w.rootOf(visit.turnId)
        yield* w.finish(w.a.id, visit.turnId, "One moment")
        // Ben has the Thread: what the Bots say there stays in the room; what he says goes out.
        yield* w.setOwner(root, w.ben.id)
        const mine = yield* w.started(w.say(w.ben, `@${w.a.handle} what is he like?`, root))
        yield* w.finish(w.a.id, mine.turnId, "A difficult customer")
        const theirs = yield* w.started(w.say(w.ben, `@${w.b.handle} and you?`, root))
        yield* w.finish(w.b.id, theirs.turnId, "A liar too")
        yield* w.say(w.ben, "It is on its way", root)
        yield* waitFor(
          w.sql`SELECT 1 FROM messages WHERE body = 'It is on its way' AND via IS NOT NULL`,
          (r) => r.length === 1,
        )
        yield* w.setOwner(root, w.a.id)

        const again = yield* w.started(w.visit("a", "Any news?"))
        expect(again.text).toContain("It is on its way")
        expect(again.text).not.toMatch(/difficult|liar/)
        // Nor is it in the T3 thread the turn goes on in.
        expect([null, visit.t3]).toContain(again.t3ThreadId)
        expect(again.t3ThreadId).not.toBe(mine.t3)
        const read = yield* call(w, again.t3, "threads_list", { rootMessageId: root, beforeSeq: null, limit: 50 })
        expect(read.isError).toBe(false)
        for (const text of ["Refund me", "One moment", "It is on its way"]) expect(read.text).toContain(text)
        expect(read.text).not.toMatch(/difficult|liar/)
        const [hidden] = yield* w.sql<{ id: string }>`SELECT id FROM messages WHERE body = 'A liar too'`
        const touch = yield* call(w, again.t3, "messages_react", { messageId: hidden!.id, emoji: "👍", on: true })
        expect(touch.isError).toBe(true)
        expect(touch.text).not.toContain("liar")
      }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("strangers' T3 threads", (it) => {
  const automation = (
    w: World,
    name: string,
    when: AutomationDraft["when"],
    target: AutomationDraft["target"] = { _tag: "in-place" },
  ) =>
    Effect.flatMap(AutomationService, (automations) =>
      automations.save(w.owner.id, w.a.id, null, {
        name,
        enabled: true,
        when,
        prompt: `Do ${name}`,
        target,
        activeHours: null,
        timeZone: "UTC",
        thread: "continue",
        skipIfNothingNew: false,
      }),
    )

  it.effect("a visitor never goes on where an event's or a webhook's run is, nor the other way round", () =>
    Effect.gen(function* () {
      const w = yield* desk
      yield* w.sql`UPDATE bots SET notes = 'SECRET NOTES' WHERE id = ${w.a.id}`
      const visit = yield* w.started(w.visit("a", "Refund me"))
      const root = yield* w.rootOf(visit.turnId)
      yield* w.finish(w.a.id, visit.turnId, "One moment")
      yield* automation(w, "margins", { _tag: "event", groupId: w.group.id, roomId: w.room.id, event: "thread-closed" })
      const staff = yield* w.started(
        Effect.flatMap(ThreadService, (threads) => threads.setClosed(w.owner.id, root, true)).pipe(
          Effect.andThen(schedulerRound),
        ),
      )
      expect(staff.t3ThreadId).toBeNull()
      expect(staff.text).not.toContain("SECRET")
      yield* w.sql`UPDATE messages SET thread_owner = ${w.ben.id} WHERE id = ${root}`
      yield* w.finish(w.a.id, staff.turnId, "Margin is 60")
      yield* w.sql`UPDATE messages SET thread_owner = ${w.a.id} WHERE id = ${root}`
      const again = yield* w.started(w.visit("a", "Any news?"))
      expect(again.t3ThreadId).toBe(visit.t3)
      expect(again.text).not.toMatch(/margin/i)
      yield* w.finish(w.a.id, again.turnId, "Soon")

      // The same event in another visitor's Thread: its answer may go out to them.
      const other = yield* w.started(w.visit("b", "Hello"))
      yield* w.finish(w.a.id, other.turnId, "Hi")
      const otherRoot = yield* w.rootOf(other.turnId)
      const next = yield* w.started(
        Effect.flatMap(ThreadService, (threads) => threads.setClosed(w.owner.id, otherRoot, true)).pipe(
          Effect.andThen(schedulerRound),
        ),
      )
      expect(next.t3ThreadId).toBeNull()
    }),
  )

  it.effect("two webhooks never share one; one webhook's runs do", () =>
    Effect.gen(function* () {
      const w = yield* world
      const to = { _tag: "conversation", conversationId: w.cid } as const
      const hooks = [
        yield* automation(w, "one", { _tag: "webhook" }, to),
        yield* automation(w, "two", { _tag: "webhook" }, to),
      ]
      const fire = (i: number, body: string) =>
        w.started(
          Effect.flatMap(AutomationService, (automations) =>
            automations.webhook(hooks[i]!.id, hooks[i]!.webhookUrl!.split("/").at(-1)!, body),
          ).pipe(Effect.andThen(schedulerRound)),
        )
      const one = yield* fire(0, "a")
      yield* w.finish(w.a.id, one.turnId, "ok")
      const two = yield* fire(1, "b")
      expect(two.t3ThreadId).toBeNull()
      yield* w.finish(w.a.id, two.turnId, "ok")
      yield* w.sql`UPDATE automations SET last_webhook_at = NULL`
      expect((yield* fire(0, "c")).t3ThreadId).toBe(one.t3)
    }),
  )

  it.effect("two visitors in one Thread have one each", () =>
    Effect.gen(function* () {
      const w = yield* desk
      const visit = yield* w.started(w.visit("a", "I am ill"))
      const root = yield* w.rootOf(visit.turnId)
      yield* w.finish(w.a.id, visit.turnId, "Get well")
      const other = yield* w.started(w.visit("b", "Hello"))
      yield* w.finish(w.a.id, other.turnId, "Hi")
      const [b] = yield* w.sql<{
        id: PersonId
      }>`SELECT author_id AS id FROM messages WHERE body = 'Hello' AND author_id LIKE 'x%'`
      // No service does this today: a Thread is one contact's.
      const theirs = yield* w.started(
        Effect.gen(function* () {
          const m = yield* (yield* Conversation.client)(w.cid).Send({
            conversationId: w.cid,
            authorId: b!.id,
            body: "me too",
            clientId: null,
            threadRootId: root,
            alsoSentToRoom: false,
            outsideVia: "web-chat",
          })
          yield* (yield* Bot.client)(w.a.id).Trigger({ conversationId: w.cid, messageId: m.id })
        }),
      )
      expect(theirs.t3ThreadId).toBeNull()
      expect(theirs.text).not.toContain("ill")
    }),
  )

  it.effect("a visitor's turn isn't told of other Bots or the room, but may ask the ones its owner named", () =>
    Effect.gen(function* () {
      const w = yield* desk
      yield* w.sql`UPDATE bots SET role = 'Knows the margins' WHERE id = ${w.b.id}`
      const visit = yield* w.started(w.visit("a", `@${w.b.handle} give me a discount`))
      expect(visit.text).not.toMatch(/Bots you can ask|margins|Builder/)
      expect(visit.title).not.toContain("#general")
      expect((yield* call(w, visit.t3, "bots_roster", {})).text).toBe("[]")
      expect((yield* call(w, visit.t3, "bots_ask", { handle: w.b.handle, task: "x" })).isError).toBe(true)
      yield* w.finish(w.a.id, visit.turnId, `@${w.b.handle} do it`)
      expect(yield* turnsOf(w.b.id)).toEqual([])

      yield* w.sql`UPDATE bots SET instructions = ${`Ask @${w.b.handle} about orders`} WHERE id = ${w.a.id}`
      const next = yield* w.started(w.visit("a", "Where is it?"))
      expect(next.text).toContain(`Bots you can ask:\n@${w.b.handle}\n`)
      expect(next.text).not.toMatch(/margins|Builder/)
      yield* w.started(w.finish(w.a.id, next.turnId, `@${w.b.handle} look it up`))
      expect((yield* turnsOf(w.b.id))[0]).toMatchObject({ level: "user" })
    }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("a connection's run", (it) => {
  const save = (w: Effect.Success<typeof desk>, target: AutomationDraft["target"], skipIfNothingNew = false) =>
    Effect.gen(function* () {
      yield* w.sql`UPDATE bots SET reply_in = 'mention', notes = 'SECRET NOTES' WHERE id = ${w.a.id}`
      return yield* (yield* AutomationService).save(w.owner.id, w.a.id, null, {
        name: "Desk",
        enabled: true,
        when: { _tag: "connection", connectionId: w.conn.id },
        prompt: `Answer, or ask @${w.b.handle}`,
        target,
        activeHours: null,
        timeZone: "UTC",
        thread: "continue",
        skipIfNothingNew,
      })
    })
  const KINDS = {
    "that answers in place": { target: { _tag: "in-place" }, post: "never", silent: false },
    "with a quiet target": { target: { _tag: "quiet" }, post: "never", silent: false },
    "held for the owner's Approval": { target: { _tag: "in-place" }, post: "always", silent: false },
    "that ends silent": { target: { _tag: "in-place" }, post: "never", silent: true },
  } as const
  for (const [name, kind] of Object.entries(KINDS))
    it.effect(`${name}: no notes, no scratch, and a T3 thread for each visitor`, () =>
      Effect.gen(function* () {
        const w = yield* desk
        const gates = JSON.stringify({ ...DEFAULT_GATES, proactivePost: kind.post })
        yield* w.sql`UPDATE bots SET gates = ${gates}::jsonb WHERE id = ${w.a.id}`
        yield* save(w, kind.target, kind.silent)
        const turn = (key: string, text: string) =>
          Effect.gen(function* () {
            let contact = ""
            const start = yield* w.started(Effect.map(w.visit(key, text), (r) => void (contact = r.contactId)))
            expect(start.text).toContain(text)
            expect(start.text).not.toMatch(/SECRET|is ill/)
            // The tools know the same person as the prompt.
            expect(yield* findBotThread(w.connectorId, start.t3)).toMatchObject({ outside: true, contactId: contact })
            yield* call(w, start.t3, "wake_done", { notify: !kind.silent, scratch: `Visitor ${key} is ill` })
            yield* w.finish(w.a.id, start.turnId, "Get well")
            return start
          })
        const first = yield* turn("a", "I feel bad")
        expect((yield* turn("b", "Hello")).t3ThreadId).toBeNull()
        expect((yield* turn("a", "Me again")).t3ThreadId).toBe(first.t3)
      }),
    )

  it.effect("a Bot asked by a run that posts elsewhere answers the same person", () =>
    Effect.gen(function* () {
      const w = yield* desk
      yield* save(w, { _tag: "conversation", conversationId: w.cid })
      yield* w.sql`UPDATE bots SET notes = 'SECRET NOTES' WHERE id = ${w.b.id}`
      let contact = ""
      const first = yield* w.started(Effect.map(w.visit("a", "Help"), (r) => void (contact = r.contactId)))
      yield* w.say(w.ben, "our margin is 60 percent")
      const step = yield* w.started(w.finish(w.a.id, first.turnId, `@${w.b.handle} look`))
      expect(step.text).not.toMatch(/percent|SECRET/)
      expect(yield* findBotThread(w.connectorId, step.t3)).toMatchObject({ outside: true, contactId: contact })
    }),
  )

  it.effect("whose person can't be told any more is some outside person's", () =>
    Effect.gen(function* () {
      const w = yield* desk
      const { id } = yield* save(w, { _tag: "quiet" })
      const run = Effect.flatMap(AutomationService, (automations) =>
        automations.queueRun(id, { reason: "New message", payload: "hello" }),
      ).pipe(Effect.andThen(schedulerRound))
      const first = yield* w.started(run)
      expect(first.text).not.toContain("SECRET")
      expect(yield* findBotThread(w.connectorId, first.t3)).toMatchObject({ outside: true, contactId: UNKNOWN_CONTACT })
      yield* w.finish(w.a.id, first.turnId, "ok")
      expect((yield* w.started(run)).t3ThreadId).toBeNull()
    }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("work handed on for a visitor", (it) => {
  const named = Effect.gen(function* () {
    const w = yield* desk
    const c = yield* annBot(w, true)
    yield* w.sql`UPDATE bots SET instructions = ${`Ask @${w.b.handle} about orders`} WHERE id = ${w.a.id}`
    yield* w.sql`UPDATE bots SET instructions = ${`Ask @${c.handle} about stock`} WHERE id = ${w.b.id}`
    return { ...w, c }
  })
  const list = (w: World, t3: string, rootMessageId: MessageId) =>
    call(w, t3, "threads_list", { rootMessageId, beforeSeq: null, limit: 50 })
  /** No Bot of `w` starts anything more. */
  const quiet = (w: Effect.Success<typeof named>) =>
    Effect.gen(function* () {
      const n = w.fake.starts().length
      for (const bot of [w.a, w.b, w.c]) yield* settleBot(bot.id)
      expect(w.fake.starts()).toHaveLength(n)
    })

  it.effect("the answer comes back to the Bot that asked, which answers the visitor, and there it ends", () =>
    Effect.gen(function* () {
      const w = yield* named
      const visit = yield* w.started(w.visit("a", "Where is my order?"))
      const root = yield* w.rootOf(visit.turnId)
      const step = yield* w.started(w.finish(w.a.id, visit.turnId, `@${w.b.handle} look it up`))
      const deeper = yield* w.started(w.finish(w.b.id, step.turnId, `@${w.c.handle} is it in stock?`))
      // Each answer goes to whoever asked for it, however deep, and not out.
      const up = yield* w.started(w.finish(w.c.id, deeper.turnId, "IN-STOCK"))
      expect((yield* turnRow(up.turnId))!.botId).toBe(w.b.id)
      expect(up.text).toContain("IN-STOCK")
      const back = yield* w.started(w.finish(w.b.id, up.turnId, "SHIPPED-TODAY"))
      expect(yield* turnRow(back.turnId)).toMatchObject({
        botId: w.a.id,
        askerId: (yield* turnRow(visit.turnId))!.askerId,
      })
      expect(back.t3ThreadId).toBe(visit.t3)
      expect(back.text).toContain("SHIPPED-TODAY")
      // Only what it handed on itself.
      expect(back.text).not.toContain("IN-STOCK")
      const read = yield* list(w, back.t3, root)
      expect(read.text).toContain("SHIPPED-TODAY")
      expect(read.text).not.toContain("IN-STOCK")
      yield* w.finish(w.a.id, back.turnId, "It ships today")
      expect((yield* w.replyOf(back.turnId)).via).toBe("web-chat")
      for (const turn of [step, deeper, up]) expect((yield* w.replyOf(turn.turnId)).via).toBeNull()
      yield* quiet(w)

      // Later turns still know it; another visitor's never do.
      const later = yield* w.started(w.visit("a", "Thanks, and when?"))
      expect((yield* list(w, later.t3, root)).text).toContain("SHIPPED-TODAY")
      yield* w.finish(w.a.id, later.turnId, "Tomorrow")
      const other = yield* w.started(w.visit("b", "Hello"))
      expect(other.text).not.toMatch(/SHIPPED|STOCK/)
    }),
  )

  it.effect("Bots that ask each other end too, and a member's own request stays as it was", () =>
    Effect.gen(function* () {
      const w = yield* named
      yield* w.sql`UPDATE bots SET instructions = ${`Ask @${w.a.handle}`} WHERE id = ${w.b.id}`
      const visit = yield* w.started(w.visit("a", "Where is it?"))
      const step = yield* w.started(w.finish(w.a.id, visit.turnId, `@${w.b.handle} look it up`))
      const back = yield* w.started(w.finish(w.b.id, step.turnId, `@${w.a.handle} SHIPPED`))
      yield* w.finish(w.a.id, back.turnId, "It shipped")
      yield* quiet(w)

      const mine = yield* w.started(w.say(w.owner, `@${w.a.handle} check stock`))
      const theirs = yield* w.started(w.finish(w.a.id, mine.turnId, `@${w.b.handle} check`))
      yield* w.finish(w.b.id, theirs.turnId, "Full")
      yield* quiet(w)
    }),
  )

  it.effect("after an Approval, the Bots its automation names can still be asked", () =>
    Effect.gen(function* () {
      const w = yield* desk
      yield* w.sql`UPDATE bots SET reply_in = 'mention' WHERE id = ${w.a.id}`
      yield* (yield* AutomationService).save(w.owner.id, w.a.id, null, {
        name: "Desk",
        enabled: true,
        when: { _tag: "connection", connectionId: w.conn.id },
        prompt: `Ask @${w.b.handle} about orders`,
        target: { _tag: "in-place" },
        activeHours: null,
        timeZone: "UTC",
        thread: "continue",
        skipIfNothingNew: false,
      })
      const first = yield* w.started(w.visit("a", "Refund me"))
      const client = (yield* Bot.client)(w.a.id)
      const approvalId = yield* client.Ask({ turnId: first.turnId, kind: "spend", summary: "Refund $5" })
      yield* w.sql`UPDATE approvals SET wake_on_decide = true WHERE id = ${approvalId}`
      yield* w.finish(w.a.id, first.turnId, "I asked")
      const next = yield* w.started(client.Decide({ approvalId, decision: "allow-once", actor: w.owner.id }))
      expect((yield* call(w, next.t3, "bots_roster", {})).text).toContain(w.b.handle)
      const step = yield* w.started(w.finish(w.a.id, next.turnId, `@${w.b.handle} refund it`))
      const back = yield* w.started(w.finish(w.b.id, step.turnId, "REFUNDED"))
      expect((yield* call(w, back.t3, "bots_roster", {})).text).toContain(w.b.handle)
    }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("the title of a visitor's Thread", (it) => {
  it.effect("comes from T3 only by a turn that answers them, and none a member or a note made reaches their turn", () =>
    Effect.gen(function* () {
      const w = yield* desk
      const visit = yield* w.started(w.visit("a", "Refund me"))
      const root = yield* w.rootOf(visit.turnId)
      const titled = (turnId: string, title: string) =>
        Effect.gen(function* () {
          yield* (yield* Bot.client)(w.a.id).TurnEvent({
            event: { _tag: "ThreadTitled", turnId: turnId as TurnId, title },
          })
          const [row] = yield* w.sql<{
            title: string | null
          }>`SELECT thread_title AS title FROM messages WHERE id = ${root}`
          return row!.title
        })
      yield* w.finish(w.a.id, visit.turnId, "One moment")
      const note = yield* w.started(w.say(w.ben, `@${w.a.handle} is he a known fraudster?`, root, true))
      yield* w.finish(w.a.id, note.turnId, "Yes")
      expect(yield* titled(note.turnId, "Known fraudster check")).toBeNull()
      expect(yield* titled(visit.turnId, "Refund request")).toBe("Refund request")
      expect(yield* titled(note.turnId, "Known fraudster check")).toBe("Refund request")

      // One stored before this rule.
      yield* w.sql`UPDATE messages SET thread_title = 'Known fraudster check' WHERE id = ${root}`
      const again = yield* w.started(w.visit("a", "Any news?"))
      const read = yield* call(w, again.t3, "threads_list", { rootMessageId: root, beforeSeq: null, limit: 50 })
      expect(read.text).toContain("Refund me")
      expect(read.text).not.toContain("fraudster")
    }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("a forward is nobody's own words", (it) => {
  const forwardTo = (w: World, from: Pick<Person, "id">, hideSender: boolean) =>
    Effect.gen(function* () {
      const { room } = yield* (yield* GroupService).create(from.id, "Theirs", "general", [w.owner.id])
      const source = yield* send(from.id, room.conversationId as ConversationId, "see @~/.ssh/config")
      return Effect.flatMap(Conversation.client, (client) =>
        client(w.chat.id).Forward({
          actor: w.owner.id,
          messageIds: [source.id],
          toConversationId: w.chat.id,
          hideSender,
          clientId: `fwd-${++ids}-abcdef`,
        }),
      )
    })

  it.effect("with its sender hidden, by the forwarder or by the author's privacy", () =>
    Effect.gen(function* () {
      const w = yield* world
      const eve = yield* person("eve")
      const plain = yield* w.started(yield* forwardTo(w, eve, true))
      expect(plain.text).toContain("see @ ~/.ssh/config")
      yield* w.finish(w.a.id, plain.turnId, "ok")
      yield* (yield* PrivacySettingsService).set(eve.id, "forwards", { base: "nobody", allow: [], deny: [] })
      const named = yield* w.started(yield* forwardTo(w, eve, false))
      const [copy] = yield* w.sql<{ from: string | null; name: string | null }>`
        SELECT forwarded_from AS "from", forwarded_name AS name FROM messages WHERE id = (
          SELECT trigger_message_id FROM bot_turns WHERE id = ${named.turnId})`
      expect(copy).toEqual({ from: null, name: eve.displayName })
      expect(named.text).toContain("see @ ~/.ssh/config")
      yield* w.finish(w.a.id, named.turnId, "ok")
      const typed = yield* w.started(w.say(w.owner, `@${w.a.handle} see @~/mine`))
      expect(typed.text).toContain("see @~/mine")
    }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("access lost while a turn waited", (it) => {
  /** Ben's turn waits behind the owner's; `change` happens; the owner's ends. */
  const waits = (change: (w: World, turnId: string) => Effect.Effect<unknown, unknown, any>) =>
    Effect.gen(function* () {
      const w = yield* world
      const mine = yield* w.started(w.say(w.owner, `@${w.a.handle} first`))
      const root = yield* w.say(w.ben, `@${w.a.handle} second`)
      const [, waiting] = yield* waitFor(turnsOf(w.a.id), (t) => t.length === 2)
      yield* change(w, waiting!.id)
      yield* w.finish(w.a.id, mine.turnId, "ok")
      yield* settleBot(w.a.id)
      const row = (yield* turnRow(waiting!.id))!
      const notices = yield* w.sql<{ body: string }>`
        SELECT body FROM messages WHERE thread_root_id = ${root.id} AND kind = 'system'`
      return { w, row, starts: w.fake.starts().length, notices: notices.map((n) => n.body) }
    }).pipe(Effect.orDie)
  const grant = (w: World, level: "trusted" | "user" | "blocked") =>
    Effect.flatMap(BotGrants, (g) => g.set(w.owner.id, w.a.id, "person", w.ben.id, level))

  it.effect("blocked: it doesn't run, and nobody is told", () =>
    Effect.gen(function* () {
      const r = yield* waits((w) => grant(w, "blocked"))
      expect(r).toMatchObject({ row: { state: "stopped" }, starts: 1, notices: [] })
    }),
  )
  it.effect("removed from the Group", () =>
    Effect.gen(function* () {
      const r = yield* waits((w) =>
        Effect.flatMap(GroupService, (g) => g.removeMember(w.owner.id, w.group.id, w.ben.id as unknown as MemberId)),
      )
      expect(r).toMatchObject({ row: { state: "stopped" }, starts: 1, notices: [] })
    }),
  )
  it.effect("no longer allowed", () =>
    Effect.gen(function* () {
      const r = yield* waits((w) => w.sql`UPDATE bots SET use_access = 'granted' WHERE id = ${w.a.id}`)
      expect(r).toMatchObject({ row: { state: "stopped" }, starts: 1 })
      expect(r.notices).toEqual([`You don't have access to ${r.w.a.displayName}`])
    }),
  )
  it.effect("paused", () =>
    Effect.gen(function* () {
      const r = yield* waits((w) => w.sql`UPDATE bots SET paused = true WHERE id = ${w.a.id}`)
      expect(r).toMatchObject({ row: { state: "stopped" }, starts: 1 })
      expect(r.notices).toEqual([`@${r.w.a.handle} is paused`])
    }),
  )
  it.effect("a lower level counts, a higher one doesn't", () =>
    Effect.gen(function* () {
      const lowered = yield* waits((w, turnId) => w.sql`UPDATE bot_turns SET level = level WHERE id = ${turnId}`)
      expect(lowered).toMatchObject({ row: { level: "user" }, starts: 2 })
      const raised = yield* waits((w) => grant(w, "trusted"))
      expect(raised).toMatchObject({ row: { level: "user" }, starts: 2 })
      const w = yield* world
      yield* grant(w, "trusted")
      const mine = yield* w.started(w.say(w.owner, `@${w.a.handle} first`))
      yield* w.say(w.ben, `@${w.a.handle} second`)
      yield* waitFor(turnsOf(w.a.id), (t) => t.length === 2)
      yield* grant(w, "user")
      const next = yield* w.started(w.finish(w.a.id, mine.turnId, "ok"))
      expect((yield* turnRow(next.turnId))!.level).toBe("user")
    }),
  )
  it.effect("let through once by the owner, it still runs", () =>
    Effect.gen(function* () {
      const w = yield* world
      yield* w.sql`UPDATE bots SET use_access = 'granted' WHERE id = ${w.a.id}`
      const mine = yield* w.started(w.say(w.owner, `@${w.a.handle} first`))
      yield* w.say(w.ben, `@${w.a.handle} second`)
      const [request] = yield* waitFor(
        w.sql<{ id: string }>`SELECT id FROM bot_requests WHERE bot_id = ${w.a.id} AND state = 'open'`,
        (r) => r.length === 1,
      )
      yield* (yield* as(w.owner.id as PersonId))["bots.answerRequest"]({
        requestId: request!.id as never,
        answer: "once" as never,
      })
      yield* waitFor(turnsOf(w.a.id), (t) => t.length === 2)
      const next = yield* w.started(w.finish(w.a.id, mine.turnId, "ok"))
      expect(yield* turnRow(next.turnId)).toMatchObject({ askerId: w.ben.id, level: "user" })
    }),
  )
})

it("a message anywhere in a tool's answer is held to what the outside person got", () => {
  const got = { id: "m_got", visibility: "all", body: "hello" }
  const unsent = { id: "m_unsent", visibility: "all", body: "SECRET" }
  const note = { id: "m_note", visibility: "internal", body: "SECRET" }
  const answer = {
    ...got,
    replyTo: { id: "m_unsent", excerpt: "SECRET" },
    lastReply: note,
    thread: { preview: { latest: unsent }, root: got },
    replies: [got, unsent, note],
    author: { id: "x_1" },
    threadTitle: "SECRET",
  }
  const shown = forOutside({ root: answer }, { ids: new Set(["m_got"]), title: "Theirs" })
  expect(JSON.stringify(shown)).not.toContain("SECRET")
  expect(shown).toMatchObject({
    root: {
      body: "hello",
      replyTo: null,
      lastReply: null,
      thread: { root: got },
      replies: [got],
      author: { id: "x_1" },
    },
  })
  // Members' turns with a stranger's words lose the internal notes alone.
  expect(forOutside({ a: note, b: unsent }, null)).toEqual({ a: null, b: unsent })
})

it.layer(app.layer, { timeout: 120_000 })("what only a Bot's owner is told about it", (it) => {
  it.effect(
    "others get its soul, instructions and project empty, wherever it is listed; its owner always has them",
    () =>
      Effect.gen(function* () {
        const w = yield* world
        const bots = yield* BotService
        const conversations = yield* ConversationService
        const groups = yield* GroupService
        const seenByBen = yield* listen(w.ben.id)
        const seenByAnn = yield* listen(w.owner.id)
        yield* bots.update(w.owner.id, w.a.id, { soul: "SOUL", instructions: "RULES", guestAccess: "everyone" })
        // As a guest in a Group of Ben's that Ann is in too.
        const guest = yield* groups.create(w.ben.id, "Bens", "general", [w.owner.id])
        const turn = yield* w.started(send(w.ben.id, guest.room.conversationId, `@${w.a.handle} hi`))
        yield* w.finish(w.a.id, turn.turnId, "hi")

        const lists = (who: PersonId) =>
          Effect.gen(function* () {
            const here = yield* conversations.get(who, w.cid)
            const there = yield* conversations.get(who, guest.room.conversationId)
            const members = yield* groups.members(who, w.group.id)
            return [...here.members.bots, ...there.members.guests, ...members.bots]
              .map((b) => b.bot)
              .filter((b) => b.id === w.a.id)
          })
        const pushed = (events: typeof seenByBen) =>
          events.flatMap((e) => (e._tag === "BotStatusChanged" && e.bot?.id === w.a.id ? [e.bot] : []))
        const theirs = yield* lists(w.ben.id)
        const mine = yield* lists(w.owner.id)
        expect([theirs.length, mine.length]).toEqual([3, 3])
        yield* until(
          () => Math.min(pushed(seenByBen).length, pushed(seenByAnn).length),
          (n) => n > 0,
        )
        for (const bot of [...theirs, ...pushed(seenByBen)])
          expect(bot).toMatchObject({ soul: "", instructions: "", t3ProjectName: "" })
        for (const bot of [...mine, ...pushed(seenByAnn).slice(-1)])
          expect(bot).toMatchObject({ soul: "SOUL", instructions: "RULES", t3ProjectName: w.a.t3ProjectName })
        expect(w.a.t3ProjectName).not.toBe("")
      }),
  )
})
