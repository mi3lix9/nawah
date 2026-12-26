import { it } from "@effect/vitest"
import {
  type ChatRef,
  type Message,
  MUTE_FOREVER,
  type NotifyLevel,
  type Person,
  type PersonId,
  type TurnEvent,
} from "@nawah/contracts"
import { Deferred, Effect, Fiber, Logger } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { as, botWorld, turnStates, waitFor } from "../../test/bots.ts"
import { groupWith, person, send } from "../../test/support.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { BotService } from "../bots/BotService.ts"
import { tellOwner } from "../bots/cards.ts"
import { syncBot } from "../connectors/online.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { FolderService } from "../folders/FolderService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { ThreadService } from "../messages/ThreadService.ts"
import { BlocksService } from "../people/BlocksService.ts"
import { Presence } from "../presence/Presence.ts"
import { asMember } from "../util.ts"
import { addPhone, newBrowser, pushApp, pushNow, readVapidJwt, sessionOf, withPhone } from "./fixtures.ts"
import { MuteExceptionsService } from "./MuteExceptionsService.ts"
import { PushDevices } from "./PushDevices.ts"
import { PushService } from "./PushService.ts"
import { deliver, fanOut, MAX_AGE_MS, MAX_ATTEMPTS, loop, MAX_PER_PERSON, pushLoops, retryDelay } from "./PushWorker.ts"

const app = await pushApp()
const { state, sentTo } = app

const openChat = (a: Person, b: Person) =>
  Effect.flatMap(Effect.service(ConversationService), (c) => c.openInvitedChat(a.id, b.id))
const mute = (who: PersonId, chat: ChatRef) =>
  Effect.flatMap(Effect.service(FolderService), (f) => f.mute(who, chat, MUTE_FOREVER))
const allow = (who: PersonId, chat: ChatRef, what: { mentions?: boolean; aboutMe?: boolean; words?: string }) =>
  Effect.flatMap(Effect.service(MuteExceptionsService), (m) =>
    m.set(who, { chat, mentions: false, aboutMe: false, words: "", ...what }),
  )
const waiting = (phone: string) =>
  Effect.flatMap(
    Effect.service(SqlClient.SqlClient),
    (sql) => sql<{ attempts: number }>`
      SELECT x.attempts FROM push_deliveries x JOIN push_devices d ON d.id = x.device_id WHERE d.address = ${phone}`,
  )

/** A Group of three, each with a phone. */
const team = Effect.gen(function* () {
  const g = yield* groupWith(["ann", "ben", "cat"])
  const [ann, ben, cat] = yield* Effect.forEach(g.people, (p) => Effect.map(addPhone(p), (phone) => ({ ...p, phone })))
  const ref: ChatRef = { _tag: "Group", id: g.group.id }
  return { ...g, ann: ann!, ben: ben!, cat: cat!, ref, cid: g.rooms[0]!.conversationId }
})

it.layer(app.layer, { timeout: 120_000 })("who is notified", (it) => {
  it.effect("a Chat: the other person, never the author", () =>
    Effect.gen(function* () {
      const [ann, ben] = [yield* withPhone("Ann"), yield* withPhone("Ben")]
      const chat = yield* openChat(ann, ben)
      const m = yield* send(ann.id, chat.id, "See you at 5")
      yield* pushNow
      expect(sentTo(ben.phone)).toMatchObject([
        {
          title: "Ann",
          body: "See you at 5",
          reason: "message",
          conversationId: chat.id,
          messageId: m.id,
          muted: false,
        },
      ])
      expect(sentTo(ann.phone)).toEqual([])
    }),
  )

  it.effect("a Room: everyone for its main flow; mentions and replies say so", () =>
    Effect.gen(function* () {
      const { ann, ben, cat, cid } = yield* team
      const root = yield* send(ann.id, cid, "Release today")
      yield* pushNow
      for (const p of [ben, cat])
        expect(sentTo(p.phone)).toMatchObject([
          { title: "Team · general", body: "ann: Release today", reason: "message" },
        ])
      yield* send(ben.id, cid, `@${cat.handle} can you check?`)
      yield* pushNow
      expect(sentTo(cat.phone).at(-1)).toMatchObject({ reason: "mention" })
      yield* send(cat.id, cid, "Yes", { replyToId: root.id })
      yield* pushNow
      expect(sentTo(ann.phone).at(-1)).toMatchObject({ reason: "reply", body: "cat: Yes" })
    }),
  )

  it.effect("a thread reply: its followers only, and the root's author as a reply", () =>
    Effect.gen(function* () {
      const { ann, ben, cat, cid } = yield* team
      const root = yield* send(ann.id, cid, "Plan")
      yield* pushNow
      const before = sentTo(cat.phone).length
      yield* send(ben.id, cid, "First", { threadRootId: root.id })
      yield* pushNow
      expect(sentTo(ann.phone).at(-1)).toMatchObject({ reason: "reply", threadRootId: root.id })
      expect(sentTo(cat.phone)).toHaveLength(before)
      yield* send(ann.id, cid, "Second", { threadRootId: root.id })
      yield* pushNow
      // Ben follows the thread since they wrote in it.
      expect(sentTo(ben.phone).at(-1)).toMatchObject({ body: "ann: Second", reason: "message" })
      expect(sentTo(cat.phone)).toHaveLength(before)
    }),
  )

  it.effect("a Channel: a mention, never a plain post, and never who wrote an unsigned one", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const [ann, ben] = [yield* withPhone("Ann"), yield* withPhone("Ben")]
      const { channel } = yield* channels.create(ann.id, {
        name: "News",
        handle: `news${Math.random().toString(36).slice(2, 8)}`,
        about: null,
        visibility: "public",
      })
      yield* channels.join(ben.id, { channelId: channel.id, code: null, showIn: "feed", topics: null })
      yield* send(ann.id, channel.conversationId, "A post")
      yield* pushNow
      expect(sentTo(ben.phone)).toEqual([])
      yield* send(ann.id, channel.conversationId, `Thanks @${ben.handle}`)
      yield* pushNow
      expect(sentTo(ben.phone)).toMatchObject([{ title: "News (2)", reason: "mention" }])
      expect(JSON.stringify(sentTo(ben.phone))).not.toContain("Ann")
      // Muted, a mention still passes until they turn that off.
      yield* channels.mute(ben.id, channel.id, MUTE_FOREVER)
      yield* allow(ben.id, { _tag: "Conversation", id: channel.conversationId }, { mentions: false })
      yield* send(ann.id, channel.conversationId, `Again @${ben.handle}`)
      yield* pushNow
      expect(sentTo(ben.phone)).toHaveLength(1)
    }),
  )

  it.effect("a chat they read before it is sent stays quiet, on every device", () =>
    Effect.gen(function* () {
      const { ann, ben, cat, cid } = yield* team
      const root = yield* send(ann.id, cid, "Read at once")
      yield* fanOut()
      yield* (yield* ConversationService).markRead(ben.id, cid, root.seq)
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      expect(sentTo(ben.phone)).toEqual([])
      expect(sentTo(cat.phone)).toHaveLength(1)
      // A thread has a read mark of its own.
      yield* send(ben.id, cid, "In the thread", { threadRootId: root.id })
      yield* (yield* ThreadService).markRead(ann.id, root.id)
      yield* pushNow
      expect(sentTo(ann.phone)).toEqual([])
    }),
  )

  it.effect("nothing in Do not disturb, and nothing later for it", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const [ann, ben] = [yield* withPhone("Ann"), yield* withPhone("Ben")]
      const chat = yield* openChat(ann, ben)
      yield* send(ann.id, chat.id, "Shh")
      yield* fanOut()
      // What the Presence entity stores; the worker reads only this.
      yield* sql`UPDATE person_status SET dnd = true WHERE person_id = ${ben.id}`
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      yield* sql`UPDATE person_status SET dnd = false WHERE person_id = ${ben.id}`
      yield* TestClock.adjust("1 hour")
      yield* deliver()
      expect(sentTo(ben.phone)).toEqual([])
    }),
  )

  it.effect("someone online, with an app or a forgotten tab open, is notified all the same", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const [ann, ben] = [yield* withPhone("Ann"), yield* withPhone("Ben")]
      const chat = yield* openChat(ann, ben)
      const client = (yield* Presence.client)(ben.id)
      yield* client.Heartbeat({ clientId: "forgotten-tab", idle: false })
      expect(yield* sql`SELECT presence FROM person_status WHERE person_id = ${ben.id}`).toEqual([
        { presence: "online" },
      ])
      yield* send(ann.id, chat.id, "Are you there?")
      yield* pushNow
      expect(sentTo(ben.phone)).toMatchObject([{ body: "Are you there?" }])
      yield* client.Disconnect({ clientId: "forgotten-tab" })
    }),
  )

  it.effect("nobody who blocked the author, and nobody who turned notifications off", () =>
    Effect.gen(function* () {
      const { ann, ben, cat, cid } = yield* team
      yield* (yield* BlocksService).add(ben.id, ann.id)
      yield* (yield* PushDevices).setSettings(cat.id, { enabled: false })
      yield* send(ann.id, cid, "Hello all")
      yield* pushNow
      expect(sentTo(ben.phone)).toEqual([])
      expect(sentTo(cat.phone)).toEqual([])
    }),
  )

  it.effect("a Bot's reply notifies when it is finished; its steps never do", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { owner, bot, chat } = yield* botWorld()
      const phone = yield* addPhone(owner)
      const from = { conversationId: chat.id, authorId: bot.id, clientId: null, threadRootId: null } as const
      yield* messages.send({ ...from, body: "Reading files", kind: "bot-step", alsoSentToRoom: false })
      const reply = yield* messages.send({
        ...from,
        body: "Wor",
        kind: "bot-reply",
        streaming: true,
        alsoSentToRoom: false,
      })
      yield* pushNow
      expect(sentTo(phone)).toEqual([])
      yield* messages.setBody(reply.id, "Work is done", false)
      yield* pushNow
      expect(sentTo(phone)).toMatchObject([{ title: "Pony", body: "Work is done" }])
    }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("a Bot reply that was on screen while it was written", (it) => {
  /** A Bot's empty reply in its owner's chat, marked read by the open app as it appears. */
  const seenEmpty = (inThread: boolean) =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { owner, bot, chat } = yield* botWorld()
      const phone = yield* addPhone(owner)
      const root = inThread
        ? yield* messages.send({
            conversationId: chat.id,
            authorId: owner.id,
            body: "Do it",
            clientId: null,
            threadRootId: null,
            alsoSentToRoom: false,
          })
        : null
      const reply = yield* messages.send({
        conversationId: chat.id,
        authorId: bot.id,
        body: "",
        clientId: null,
        threadRootId: root?.id ?? null,
        alsoSentToRoom: false,
        kind: "bot-reply",
        streaming: true,
      })
      const mark = Effect.gen(function* () {
        if (root) yield* (yield* ThreadService).markRead(owner.id, root.id)
        else yield* (yield* ConversationService).markRead(owner.id, chat.id, reply.seq)
      })
      yield* mark
      return { owner, chat, phone, reply, mark, finish: messages.setBody(reply.id, "Work is done", false) }
    })

  for (const inThread of [false, true]) {
    const where = inThread ? "in a thread" : "in the chat"
    it.effect(`${where}: notifies when it is finished, however long it took`, () =>
      Effect.gen(function* () {
        const { phone, finish } = yield* seenEmpty(inThread)
        yield* pushNow
        yield* TestClock.adjust("2 hours")
        yield* pushNow
        expect(sentTo(phone)).toEqual([])
        yield* finish
        yield* pushNow
        expect(sentTo(phone)).toMatchObject([{ body: "Work is done" }])
        // Writing the same final text again is not another reply.
        yield* finish
        yield* pushNow
        expect(sentTo(phone)).toHaveLength(1)
      }),
    )

    it.effect(`${where}: stays quiet when the app marks it again, with the text there`, () =>
      Effect.gen(function* () {
        const { phone, mark, finish } = yield* seenEmpty(inThread)
        yield* TestClock.adjust("1 minute")
        yield* finish
        yield* fanOut()
        expect(yield* waiting(phone)).toHaveLength(1)
        yield* TestClock.adjust("1 second")
        // The same seq as the first time: nothing moves but the time of the mark.
        yield* mark
        yield* TestClock.adjust("4 seconds")
        yield* deliver()
        expect(sentTo(phone)).toEqual([])
        expect(yield* waiting(phone)).toEqual([])
      }),
    )
  }

  it.effect("the newest message on screen is what to mark again: an older seq says nothing about the rest", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const conversations = yield* ConversationService
      const sql = yield* SqlClient.SqlClient
      const { owner, chat, reply } = yield* seenEmpty(false)
      const readAt = sql<{ readAt: number }>`
        SELECT read_at FROM participants WHERE conversation_id = ${chat.id} AND member_id = ${owner.id}`.pipe(
        Effect.map((r) => r[0]!.readAt),
      )
      const later = yield* messages.send({
        conversationId: chat.id,
        authorId: owner.id,
        body: "Also this",
        clientId: null,
        threadRootId: null,
        alsoSentToRoom: false,
      })
      const before = yield* readAt
      yield* TestClock.adjust("1 minute")
      yield* conversations.markRead(owner.id, chat.id, reply.seq)
      expect(yield* readAt).toBe(before)
      yield* conversations.markRead(owner.id, chat.id, later.seq)
      expect(yield* readAt).toBe(before + 60_000)
    }),
  )

  it.effect("a failed reply notifies; one that somebody stopped doesn't", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { owner, bot, chat, fake } = yield* botWorld()
      const phone = yield* addPhone(owner)
      yield* send(owner.id, chat.id, "long job")
      yield* waitFor(Effect.sync(fake.starts), (s) => s.length === 1)
      yield* fake.emit(bot.id, (turnId) => ({ _tag: "Text", turnId, text: "Working on" }))
      yield* (yield* as(owner.id))["bots.stop"]({ botId: bot.id, turnId: fake.starts()[0]!.turnId })
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "stopped")
      const ended = (words: string) =>
        waitFor(
          sql`SELECT 1 FROM messages WHERE conversation_id = ${chat.id} AND NOT streaming AND body LIKE ${`%${words}`}`,
          (r) => r.length === 1,
        )
      yield* ended("Stopped.")
      yield* pushNow
      expect(sentTo(phone)).toEqual([])
      yield* send(owner.id, chat.id, "another job")
      yield* waitFor(Effect.sync(fake.starts), (s) => s.length === 2)
      yield* fake.emit(bot.id, (turnId) => ({ _tag: "Failed", turnId, reason: "no more credit" }))
      yield* ended("Failed: no more credit")
      yield* pushNow
      expect(sentTo(phone)).toHaveLength(1)
      expect(sentTo(phone)[0]!.body).toContain("Failed: no more credit")
    }),
  )

  it.effect("a reply interrupted because its computer's connection closed doesn't notify", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      const phone = yield* addPhone(owner)
      yield* send(owner.id, chat.id, "long job")
      yield* waitFor(Effect.sync(fake.starts), (s) => s.length === 1)
      yield* fake.emit(bot.id, (turnId) => ({ _tag: "Text", turnId, text: "Working on" }))
      const sql = yield* SqlClient.SqlClient
      // Known once the start's answer is in; before that, losing the computer puts the turn back in the queue.
      yield* waitFor(
        sql`SELECT 1 FROM bot_turns WHERE bot_id = ${bot.id} AND t3_thread_id IS NOT NULL`,
        (r) => r.length === 1,
      )
      yield* fake.drop
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "interrupted")
      yield* waitFor(
        sql`SELECT 1 FROM messages WHERE conversation_id = ${chat.id} AND NOT streaming AND body LIKE '%went offline.'`,
        (r) => r.length === 1,
      )
      yield* pushNow
      expect(sentTo(phone)).toEqual([])
    }),
  )

  it.effect("a reply cut off by a server restart doesn't notify", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const messages = yield* MessageService
      const bots = yield* BotService
      const { owner, connectorId } = yield* botWorld()
      const phone = yield* addPhone(owner)
      // A second Bot that nothing has woken yet: its first call finds the turn an earlier server left behind.
      const bot = yield* bots.create(owner.id, {
        connectorId,
        t3ProjectId: "proj-2" as never,
        handle: `cut${Math.random().toString(36).slice(2, 9)}`,
        displayName: "Cut",
        replyIn: "mention",
        runtimeMode: "auto",
        model: null,
      })
      const chat = yield* bots.openChat(owner.id, bot.id)
      const reply = yield* messages.send({
        conversationId: chat.id,
        authorId: bot.id,
        body: "Half an ans",
        clientId: null,
        threadRootId: null,
        alsoSentToRoom: false,
        kind: "bot-reply",
        streaming: true,
      })
      yield* sql`INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, reply_message_id, state, connector_id, started_at)
                 VALUES (${`t_${bot.id}`}, ${bot.id}, ${chat.id}, ${reply.id}, ${reply.id}, 'running', ${connectorId}, 0)`
      yield* syncBot(connectorId)
      yield* waitFor(
        sql<{ body: string }>`SELECT body FROM messages WHERE id = ${reply.id} AND NOT streaming`,
        (r) => r[0]?.body === "Interrupted: the server restarted.",
      )
      yield* pushNow
      expect(sentTo(phone)).toEqual([])
    }),
  )

  it.effect("the chat itself stays read: no unread badge an older app couldn't clear, and the same receipt", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const sql = yield* SqlClient.SqlClient
      const { owner, chat, reply, finish } = yield* seenEmpty(false)
      yield* TestClock.adjust("1 minute")
      yield* finish
      expect(yield* conversations.conversationRow(owner.id, chat.id)).toMatchObject({ unread: false })
      expect(
        yield* sql`SELECT last_read_seq FROM participants WHERE conversation_id = ${chat.id} AND member_id = ${owner.id}`,
      ).toEqual([{ lastReadSeq: reply.seq }])
    }),
  )

  it.effect("a reply deleted while it was written never notifies", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { phone, reply, finish } = yield* seenEmpty(false)
      yield* sql`UPDATE messages SET deleted_at = 1 WHERE id = ${reply.id}`
      yield* finish
      yield* pushNow
      expect(sentTo(phone)).toEqual([])
    }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("access is checked when it is sent", (it) => {
  it.effect("someone removed from the Group meanwhile gets nothing", () =>
    Effect.gen(function* () {
      const { ann, ben, cat, cid, group } = yield* team
      yield* send(ann.id, cid, `Secret for @${ben.handle}`)
      yield* fanOut()
      expect(yield* waiting(ben.phone)).toHaveLength(1)
      yield* (yield* GroupService).removeMember(ann.id, group.id, asMember(ben.id))
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      expect(sentTo(ben.phone)).toEqual([])
      expect(yield* waiting(ben.phone)).toEqual([])
      expect(sentTo(cat.phone)).toHaveLength(1)
    }),
  )

  it.effect("a deleted message isn't sent; an edited one shows its new text", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const [ann, ben] = [yield* withPhone("Ann"), yield* withPhone("Ben")]
      const chat = yield* openChat(ann, ben)
      const oops = yield* send(ann.id, chat.id, "oops")
      yield* fanOut()
      yield* messages.delete(ann.id, oops.id)
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      expect(sentTo(ben.phone)).toEqual([])
      const typo = yield* send(ann.id, chat.id, "tpyo")
      yield* fanOut()
      yield* messages.edit(ann.id, typo.id, "typo")
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      expect(sentTo(ben.phone).map((n) => n.body)).toEqual(["typo"])
    }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("mute", (it) => {
  it.effect("a muted Group is quiet but for mentions and replies, unless those are off too", () =>
    Effect.gen(function* () {
      const { ann, ben, cid, ref } = yield* team
      yield* mute(ben.id, ref)
      yield* send(ann.id, cid, "Chatter")
      yield* pushNow
      expect(sentTo(ben.phone)).toEqual([])
      yield* send(ann.id, cid, `@${ben.handle} look`)
      yield* pushNow
      const [got] = sentTo(ben.phone)
      expect(got).toMatchObject({ reason: "mention", muted: true })
      expect(got!.shown.body).toContain("Muted, but you were mentioned")
      yield* allow(ben.id, ref, { mentions: false })
      yield* send(ann.id, cid, `@${ben.handle} again`)
      yield* pushNow
      expect(sentTo(ben.phone)).toHaveLength(1)
    }),
  )

  it.effect("a muted Chat is quiet for replies too, until that exception is turned on", () =>
    Effect.gen(function* () {
      const [ann, ben] = [yield* withPhone("Ann"), yield* withPhone("Ben")]
      const chat = yield* openChat(ann, ben)
      const ref: ChatRef = { _tag: "Conversation", id: chat.id }
      const mine = yield* send(ben.id, chat.id, "Lunch?")
      yield* mute(ben.id, ref)
      yield* send(ann.id, chat.id, "Yes", { replyToId: mine.id })
      yield* pushNow
      expect(sentTo(ben.phone)).toEqual([])
      yield* allow(ben.id, ref, { mentions: true })
      yield* send(ann.id, chat.id, "Now?", { replyToId: mine.id })
      yield* send(ann.id, chat.id, "Plain")
      yield* pushNow
      expect(sentTo(ben.phone)).toMatchObject([{ body: "Now?", reason: "reply", muted: true }])
    }),
  )

  it.effect("a mute that ended is no mute, and one set before sending counts", () =>
    Effect.gen(function* () {
      const { ann, ben, cat, cid, ref } = yield* team
      const t = yield* Effect.clockWith((c) => c.currentTimeMillis)
      yield* (yield* FolderService).mute(ben.id, ref, t + 1000)
      yield* TestClock.adjust("2 seconds")
      yield* send(ann.id, cid, "Hello")
      yield* fanOut()
      yield* mute(cat.id, ref)
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      expect(sentTo(ben.phone)).toHaveLength(1)
      expect(sentTo(cat.phone)).toEqual([])
    }),
  )

  it.effect("PushService.notify: through a mute with that exception on, with the reading's words", () =>
    Effect.gen(function* () {
      const push = yield* PushService
      const { ann, ben, cat, cid, ref } = yield* team
      const m = yield* send(ann.id, cid, "I can't ship before the review")
      const outsider = yield* withPhone("Dan")
      const find = (personId: PersonId, reason: "about-me" | "words") =>
        push.notify({ personId, conversationId: cid, messageId: m.id, reason, text: "Ann waits for your review" })
      yield* mute(ben.id, ref)
      yield* pushNow
      // The exception is off: nothing.
      yield* find(ben.id, "about-me")
      yield* pushNow
      expect(sentTo(ben.phone)).toEqual([])
      yield* allow(ben.id, ref, { aboutMe: true })
      yield* find(ben.id, "words")
      yield* pushNow
      expect(sentTo(ben.phone)).toEqual([])
      yield* find(ben.id, "about-me")
      yield* pushNow
      expect(sentTo(ben.phone)).toMatchObject([
        {
          title: "Team · general",
          body: "Ann waits for your review",
          reason: "about-me",
          muted: true,
          messageId: m.id,
        },
      ])
      // Cat isn't muted (the message itself notified them) and Dan can't read the chat.
      const cats = sentTo(cat.phone).length
      yield* find(cat.id, "about-me")
      yield* find(outsider.id, "about-me")
      yield* pushNow
      expect(sentTo(cat.phone)).toHaveLength(cats)
      expect(sentTo(outsider.phone)).toEqual([])
    }),
  )

  it.effect("PushService.notify: not once the exception is off, or for a mention that already came", () =>
    Effect.gen(function* () {
      const push = yield* PushService
      const { ann, ben, cid, ref } = yield* team
      yield* mute(ben.id, ref)
      yield* allow(ben.id, ref, { mentions: true, words: "the demo" })
      const plain = yield* send(ann.id, cid, "Demo at 4")
      const mention = yield* send(ann.id, cid, `@${ben.handle} the demo moved`)
      const find = (m: Message) =>
        push.notify({ personId: ben.id, conversationId: cid, messageId: m.id, reason: "words", text: "Demo time" })
      yield* pushNow
      expect(sentTo(ben.phone)).toHaveLength(1)
      yield* find(mention)
      yield* pushNow
      expect(sentTo(ben.phone)).toHaveLength(1)
      yield* find(plain)
      expect(yield* waiting(ben.phone)).toHaveLength(1)
      yield* allow(ben.id, ref, { words: "" })
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      expect(sentTo(ben.phone)).toHaveLength(1)
    }),
  )
})

const setLevel = (who: PersonId, chat: ChatRef, level: NotifyLevel | null) =>
  Effect.flatMap(Effect.service(FolderService), (f) => f.setLevel(who, chat, level))

it.layer(app.layer, { timeout: 120_000 })("levels", (it) => {
  it.effect("mentions: only mentions of me and replies to me; a Room follows its Group unless it has its own", () =>
    Effect.gen(function* () {
      const { ann, ben, cat, cid, ref } = yield* team
      const room: ChatRef = { _tag: "Conversation", id: cid }
      yield* setLevel(ben.id, ref, "mentions")
      yield* setLevel(cat.id, ref, "nothing")
      yield* setLevel(cat.id, room, "all")
      const mine = yield* send(ben.id, cid, "Mine")
      yield* pushNow
      const reasons = (phone: string) => sentTo(phone).map((n) => n.reason)
      expect(reasons(cat.phone)).toEqual(["message"])
      yield* send(ann.id, cid, "Plain")
      yield* pushNow
      expect(reasons(ben.phone)).toEqual([])
      yield* send(ann.id, cid, `@${ben.handle} you`)
      yield* pushNow
      yield* send(ann.id, cid, "Yes", { replyToId: mine.id })
      yield* pushNow
      yield* send(ann.id, cid, "@everyone now")
      yield* pushNow
      expect(reasons(ben.phone)).toEqual(["mention", "reply", "mention"])
    }),
  )

  for (const where of ["a Bot Chat", "a Room", "a thread"] as const)
    it.effect(`mentions: in ${where}, a Bot's reply that names me once it is finished is a mention, only once`, () =>
      Effect.gen(function* () {
        const messages = yield* MessageService
        const conversations = yield* ConversationService
        const sql = yield* SqlClient.SqlClient
        const { owner, bot, chat } = yield* botWorld()
        const phone = yield* addPhone(owner)
        const groups = yield* GroupService
        const made = where === "a Bot Chat" ? null : yield* groups.create(owner.id, "Team", "general", [])
        if (made) yield* groups.addBot(owner.id, made.group.id, bot.id)
        const cid = made ? made.room.conversationId : chat.id
        const row = made
          ? conversations.groupRow(owner.id, made.group.id)
          : conversations.conversationRow(owner.id, cid)
        yield* setLevel(owner.id, { _tag: "Conversation", id: cid }, "mentions")
        const from = { conversationId: cid, authorId: bot.id, clientId: null, alsoSentToRoom: false } as const
        // A thread that isn't mine: in one of mine, any reply is a reply to me.
        const root = where === "a thread" ? yield* messages.send({ ...from, body: "Status", threadRootId: null }) : null
        const reply = (body: string) =>
          Effect.gen(function* () {
            const m = yield* messages.send({
              ...from,
              body: "",
              threadRootId: root?.id ?? null,
              kind: "bot-reply",
              streaming: true,
            })
            yield* messages.setBody(m.id, body.slice(0, 8), true)
            yield* pushNow
            yield* messages.setBody(m.id, body, false)
            yield* pushNow
            return m
          })
        const items = sql<{ kind: string; messageId: string; read: boolean }>`
          SELECT kind, message_id, read_at IS NOT NULL AS read FROM inbox_items
          WHERE person_id = ${owner.id} AND kind IN ('mention', 'reply') ORDER BY created_at, id`
        yield* reply("All done")
        expect(sentTo(phone)).toEqual([])
        expect(yield* row).toMatchObject({ mentioned: false })

        const m = yield* reply(`@${owner.handle} all done`)
        const item = { kind: "mention", messageId: m.id, read: false }
        expect(sentTo(phone)).toMatchObject([{ reason: "mention", messageId: m.id }])
        expect(yield* items).toEqual([item])
        // A thread's reply isn't in the main flow, which is what the "@" marker is about.
        expect(yield* row).toMatchObject({ mentioned: root === null })

        // Written again, also after the turn went back to writing: no second item, no second notification.
        yield* messages.setBody(m.id, `@${owner.handle} all done`, false)
        yield* messages.setBody(m.id, "", true)
        yield* messages.setBody(m.id, `@${owner.handle} all done now`, false)
        expect(yield* items).toEqual([item])
      }),
    )

  it.effect("nothing: what a Bot's owner is told about the Bot itself stays unread", () =>
    Effect.gen(function* () {
      const { owner, bot, chat } = yield* botWorld()
      const services = { inbox: yield* InboxService, events: yield* LiveEvents }
      yield* setLevel(owner.id, { _tag: "Conversation", id: chat.id }, "nothing")
      yield* tellOwner(services, owner.id, bot.id, '"Daily" was turned off after 3 failed runs in a row', chat.id)
      expect(yield* services.inbox.list(owner.id, null, 10)).toMatchObject([
        { preview: '"Daily" was turned off after 3 failed runs in a row', readAt: null },
      ])
    }),
  )

  it.effect("nothing: not a mention either, and its Inbox item is read already; other people hear it", () =>
    Effect.gen(function* () {
      const { ann, ben, cat, cid, ref } = yield* team
      const sql = yield* SqlClient.SqlClient
      yield* setLevel(ben.id, ref, "nothing")
      yield* send(ann.id, cid, `@${ben.handle} @${cat.handle} look`)
      yield* pushNow
      expect(sentTo(ben.phone)).toEqual([])
      expect(sentTo(cat.phone)).toMatchObject([{ reason: "mention" }])
      const items = (who: PersonId) =>
        sql<{ read: boolean }>`SELECT read_at IS NOT NULL AS read FROM inbox_items WHERE person_id = ${who}`
      expect(yield* items(ben.id)).toEqual([{ read: true }])
      expect(yield* items(cat.id)).toEqual([{ read: false }])
      // The Room says otherwise.
      yield* setLevel(ben.id, { _tag: "Conversation", id: cid }, "mentions")
      yield* send(ann.id, cid, `@${ben.handle} again`)
      yield* pushNow
      expect(sentTo(ben.phone)).toMatchObject([{ reason: "mention" }])
    }),
  )

  it.effect("Do not disturb until a time is over every level, and once it is over the level decides alone", () =>
    Effect.gen(function* () {
      const { ann, ben, cat, cid, ref } = yield* team
      const sql = yield* SqlClient.SqlClient
      const t = yield* Effect.clockWith((c) => c.currentTimeMillis)
      yield* setLevel(cat.id, ref, "mentions")
      // As stored: the sweeper that ends it may not have come by yet.
      const dndUntil = (until: number) =>
        sql`INSERT INTO person_status (person_id, presence, dnd, dnd_until)
            SELECT id, 'online', true, ${until}::float8 FROM people WHERE id IN (${ben.id}, ${cat.id})
            ON CONFLICT (person_id) DO UPDATE SET dnd = true, dnd_until = EXCLUDED.dnd_until`
      yield* dndUntil(t + 3_600_000)
      yield* send(ann.id, cid, "@everyone during")
      yield* pushNow
      expect([sentTo(ben.phone), sentTo(cat.phone)]).toEqual([[], []])
      yield* dndUntil(t - 1)
      yield* send(ann.id, cid, "plain, after")
      yield* pushNow
      expect(sentTo(ben.phone).map((n) => n.reason)).toEqual(["message"])
      expect(sentTo(cat.phone)).toEqual([])
      yield* send(ann.id, cid, `@${cat.handle} after`)
      yield* pushNow
      expect(sentTo(cat.phone).map((n) => n.reason)).toEqual(["mention"])
    }),
  )

  it.effect("a level chosen while a notification waits holds for it", () =>
    Effect.gen(function* () {
      const [ann, ben] = [yield* withPhone("Ann"), yield* withPhone("Ben")]
      const chat = yield* openChat(ann, ben)
      yield* send(ann.id, chat.id, "Quick")
      yield* fanOut()
      yield* setLevel(ben.id, { _tag: "Conversation", id: chat.id }, "nothing")
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      expect(sentTo(ben.phone)).toEqual([])
    }),
  )

  it.effect("with a mute, a message passes both; what a mute lets through never passes nothing", () =>
    Effect.gen(function* () {
      const push = yield* PushService
      const { ann, ben, cid, ref } = yield* team
      yield* mute(ben.id, ref)
      yield* allow(ben.id, ref, { mentions: true, aboutMe: true })
      yield* setLevel(ben.id, ref, "mentions")
      yield* send(ann.id, cid, `@${ben.handle} one`)
      yield* pushNow
      expect(sentTo(ben.phone)).toMatchObject([{ reason: "mention", muted: true }])
      yield* setLevel(ben.id, ref, "nothing")
      yield* send(ann.id, cid, `@${ben.handle} two`)
      const m = yield* send(ann.id, cid, "Waiting for the review")
      yield* pushNow
      const found = {
        personId: ben.id,
        conversationId: cid,
        messageId: m.id,
        reason: "about-me",
        text: "Ann waits",
      } as const
      yield* push.notify(found)
      yield* pushNow
      expect(sentTo(ben.phone)).toHaveLength(1)
      yield* setLevel(ben.id, ref, "mentions")
      yield* push.notify(found)
      yield* pushNow
      expect(sentTo(ben.phone).at(-1)).toMatchObject({ reason: "about-me" })
    }),
  )

  it.effect("a muted Room is quiet alone, with its Group's exceptions", () =>
    Effect.gen(function* () {
      const { ann, ben, group, cid, ref } = yield* team
      const other = yield* (yield* GroupService).createRoom(ann.id, group.id, "random", null, null, null)
      yield* mute(ben.id, { _tag: "Conversation", id: cid })
      yield* send(ann.id, cid, "Quiet")
      yield* send(ann.id, other.conversationId, "Loud")
      yield* pushNow
      expect(sentTo(ben.phone)).toMatchObject([{ body: "ann: Loud" }])
      yield* send(ann.id, cid, `@${ben.handle} passes`)
      yield* pushNow
      expect(sentTo(ben.phone).at(-1)).toMatchObject({ reason: "mention", muted: true })
      yield* allow(ben.id, ref, { mentions: false })
      yield* send(ann.id, cid, `@${ben.handle} doesn't`)
      yield* pushNow
      expect(sentTo(ben.phone)).toHaveLength(2)
    }),
  )

  it.effect("a muted thread is quiet, but not the Room, nor a reply also sent there", () =>
    Effect.gen(function* () {
      const { ann, ben, cid, ref } = yield* team
      const root = yield* send(ben.id, cid, "Plan")
      yield* send(ann.id, cid, "First", { threadRootId: root.id })
      yield* pushNow
      const before = sentTo(ben.phone).length
      yield* (yield* ThreadService).mute(ben.id, root.id, MUTE_FOREVER)
      yield* send(ann.id, cid, `Second`, { threadRootId: root.id })
      yield* pushNow
      // Its author gets every reply as a "reply", which passes a muted Room by default, like a mention.
      expect(sentTo(ben.phone)).toHaveLength(before + 1)
      yield* allow(ben.id, ref, { mentions: false })
      yield* send(ann.id, cid, "Third", { threadRootId: root.id })
      yield* pushNow
      expect(sentTo(ben.phone)).toHaveLength(before + 1)
      yield* send(ann.id, cid, "Fourth", { threadRootId: root.id, alsoSentToRoom: true })
      yield* pushNow
      expect(sentTo(ben.phone)).toHaveLength(before + 2)
    }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("approvals", (it) => {
  const ask = (turnId: string, n: number): TurnEvent =>
    ({
      _tag: "ApprovalRequested",
      turnId,
      requestId: `push-req-${n}`,
      tool: "command",
      summary: "rm -rf build",
      detail: null,
    }) as never

  it.effect("the Bot's owner, through a mute and the level nothing; not once it was answered", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { owner, bot, chat, fake } = yield* botWorld()
      const phone = yield* addPhone(owner)
      yield* mute(owner.id, { _tag: "Conversation", id: chat.id })
      yield* setLevel(owner.id, { _tag: "Conversation", id: chat.id }, "nothing")
      yield* send(owner.id, chat.id, "clean up")
      yield* waitFor(Effect.sync(fake.starts), (s) => s.length === 1)
      const pending = sql<{ id: string }>`SELECT id FROM approvals WHERE bot_id = ${bot.id} AND state = 'pending'`
      yield* fake.emit(bot.id, (turnId) => ask(turnId, 1))
      const [first] = yield* waitFor(pending, (r) => r.length === 1)
      yield* waitFor(
        sql`SELECT 1 FROM push_events e JOIN inbox_items i ON i.id = e.inbox_item_id WHERE i.approval_id = ${first!.id}`,
        (r) => r.length === 1,
      )
      yield* pushNow
      expect(sentTo(phone)).toMatchObject([
        { title: "Pony", reason: "approval", approvalId: first!.id, muted: false, tag: `a:${first!.id}` },
      ])
      expect(sentTo(phone)[0]!.body).toContain("rm -rf build")
      yield* fake.emit(bot.id, (turnId) => ask(turnId, 2))
      yield* waitFor(pending, (r) => r.length === 2)
      yield* waitFor(sql`SELECT 1 FROM push_events WHERE inbox_item_id IS NOT NULL`, (r) => r.length === 1)
      yield* fanOut()
      yield* sql`UPDATE approvals SET state = 'denied' WHERE bot_id = ${bot.id}`
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      expect(sentTo(phone)).toHaveLength(1)
    }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("sending", (it) => {
  const pair = Effect.gen(function* () {
    const [ann, ben] = [yield* withPhone("Ann"), yield* withPhone("Ben")]
    return { ann, ben, chat: yield* openChat(ann, ben) }
  })

  it.effect("several messages of a chat are one notification: the newest, with the count", () =>
    Effect.gen(function* () {
      const { ann, ben, chat } = yield* pair
      for (const body of ["one", "two", "three"]) yield* send(ann.id, chat.id, body)
      yield* pushNow
      expect(sentTo(ben.phone)).toMatchObject([{ title: "Ann (3)", body: "three", unread: 3, tag: chat.id }])
    }),
  )

  it.effect("a plain message doesn't push a waiting mention aside", () =>
    Effect.gen(function* () {
      const { ann, ben, cid } = yield* team
      yield* send(ann.id, cid, `@${ben.handle} please review`)
      yield* send(ann.id, cid, "and lunch")
      yield* pushNow
      expect(sentTo(ben.phone)).toMatchObject([{ reason: "mention", unread: 2 }])
    }),
  )

  it.effect("hiding the text sends no name and no text", () =>
    Effect.gen(function* () {
      const { ann, ben, chat } = yield* pair
      yield* (yield* PushDevices).setSettings(ben.id, { hideText: true })
      yield* send(ann.id, chat.id, "The password is swordfish")
      yield* pushNow
      expect(sentTo(ben.phone)).toMatchObject([{ title: "Nawah", body: "New message", hidden: true }])
      expect(JSON.stringify(sentTo(ben.phone))).not.toMatch(/Ann|swordfish/)
    }),
  )

  it.effect("a browser reads its notification; the service sees only a signed request and a hashed topic", () =>
    Effect.gen(function* () {
      const [ann, ben] = [yield* person("Ann"), yield* person("Ben")]
      const chat = yield* openChat(ann, ben)
      const endpoint = "https://push.example.com/ben"
      const browser = yield* Effect.promise(() => newBrowser(endpoint))
      yield* (yield* PushDevices).register(ben.id, yield* sessionOf(ben.id), browser.device)
      yield* send(ann.id, chat.id, "Hi from the web")
      yield* pushNow
      const [call] = state.calls.filter((c) => c.url === endpoint)
      expect(call).toMatchObject({ ip: "93.184.216.34", headers: { "content-encoding": "aes128gcm", urgency: "high" } })
      const text = yield* Effect.promise(() => browser.read(call!.body as Uint8Array))
      expect(JSON.parse(text)).toMatchObject({ v: 1, title: "Ann", body: "Hi from the web" })
      expect(call!.headers["topic"]).toMatch(/^[\w-]{1,32}$/)
      expect(call!.headers["topic"]).not.toContain(chat.id)
      const [, jwt, key] = call!.headers["authorization"]!.match(/^vapid t=(\S+), k=(\S+)$/)!
      expect(key).toBe(app.keys.web!.publicKey)
      expect(yield* Effect.promise(() => readVapidJwt(jwt!, key!))).toMatchObject({
        aud: "https://push.example.com",
        sub: "mailto:owner@test.dev",
      })
    }),
  )

  it.effect("a name that now leads to a private address gets no request", () =>
    Effect.gen(function* () {
      const [ann, ben] = [yield* person("Ann"), yield* person("Ben")]
      const chat = yield* openChat(ann, ben)
      const endpoint = "https://rebind.example.com/ben"
      const { device } = yield* Effect.promise(() => newBrowser(endpoint))
      yield* (yield* PushDevices).register(ben.id, yield* sessionOf(ben.id), device)
      yield* send(ann.id, chat.id, "hi")
      state.ips = ["93.184.216.34", "10.0.0.7"]
      yield* pushNow.pipe(Effect.ensuring(Effect.sync(() => (state.ips = ["93.184.216.34"]))))
      expect(state.calls.filter((c) => c.url === endpoint)).toEqual([])
      expect(yield* waiting(endpoint)).toEqual([])
    }),
  )

  it.effect("a device its service reports as gone is deleted", () =>
    Effect.gen(function* () {
      const { ann, ben, chat } = yield* pair
      state.answers.set(ben.phone, {
        status: 404,
        body: JSON.stringify({ error: { code: 404, details: [{ "@type": "x" }, { errorCode: "UNREGISTERED" }] } }),
      })
      yield* send(ann.id, chat.id, "hi")
      yield* pushNow
      const sql = yield* SqlClient.SqlClient
      expect(yield* sql`SELECT 1 FROM push_devices WHERE address = ${ben.phone}`).toEqual([])
    }),
  )

  it.effect("a refusal drops the notification and keeps the device", () =>
    Effect.gen(function* () {
      const { ann, ben, chat } = yield* pair
      state.answers.set(ben.phone, { status: 400, body: "{}" })
      yield* send(ann.id, chat.id, "hi")
      yield* pushNow
      expect(yield* waiting(ben.phone)).toEqual([])
      expect(yield* (yield* PushDevices).list(ben.id, yield* sessionOf(ben.id))).toHaveLength(1)
    }),
  )

  it.effect("when the newest message is deleted, the unread one before it still notifies, and only once", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { ann, ben, chat } = yield* pair
      yield* send(ann.id, chat.id, "Told already")
      yield* pushNow
      yield* TestClock.adjust("1 minute")
      yield* send(ann.id, chat.id, "Keep this")
      const oops = yield* send(ann.id, chat.id, "oops")
      yield* fanOut()
      yield* messages.delete(ann.id, oops.id)
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      expect(sentTo(ben.phone).map((n) => n.body)).toEqual(["Told already", "Keep this"])
      yield* TestClock.adjust("1 minute")
      const gone = yield* send(ann.id, chat.id, "gone too")
      yield* fanOut()
      yield* messages.delete(ann.id, gone.id)
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      // Nothing new is left, and nothing old comes back.
      expect(sentTo(ben.phone)).toHaveLength(2)
    }),
  )

  it.effect("a thread reply that was read doesn't take an unread message of the Room with it", () =>
    Effect.gen(function* () {
      const { ann, ben, cat, cid } = yield* team
      const root = yield* send(ben.id, cid, "Plan")
      yield* pushNow
      yield* TestClock.adjust("1 minute")
      yield* send(ann.id, cid, "In the Room")
      yield* send(cat.id, cid, "In the thread", { threadRootId: root.id })
      yield* fanOut()
      yield* (yield* ThreadService).markRead(ben.id, root.id)
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      expect(sentTo(ben.phone)).toMatchObject([{ body: "ann: In the Room", threadRootId: null }])
    }),
  )

  it.effect("a deleted mention falls back to the plain message that came after it", () =>
    Effect.gen(function* () {
      const { ann, ben, cid } = yield* team
      const mention = yield* send(ann.id, cid, `@${ben.handle} look`)
      yield* send(ann.id, cid, "Lunch?")
      yield* fanOut()
      yield* (yield* MessageService).delete(ann.id, mention.id)
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      expect(sentTo(ben.phone)).toMatchObject([{ body: "ann: Lunch?", reason: "message" }])
    }),
  )

  it.effect("each message starts the wait again, so a chat that is open has time to mark it", () =>
    Effect.gen(function* () {
      const { ann, ben, chat } = yield* pair
      yield* send(ann.id, chat.id, "one")
      yield* fanOut()
      yield* TestClock.adjust("4 seconds")
      yield* send(ann.id, chat.id, "two")
      yield* fanOut()
      yield* TestClock.adjust("2 seconds")
      yield* deliver()
      expect(sentTo(ben.phone)).toEqual([])
      yield* TestClock.adjust("3 seconds")
      yield* deliver()
      expect(sentTo(ben.phone)).toMatchObject([{ body: "two", unread: 2 }])
    }),
  )

  it.effect("a steady stream of messages can't put it off for more than 30 seconds", () =>
    Effect.gen(function* () {
      const { ann, ben, chat } = yield* pair
      const sentAt: Array<number> = []
      for (let s = 0; s <= 32; s += 4) {
        yield* send(ann.id, chat.id, `at ${s}`)
        yield* fanOut()
        yield* deliver()
        if (sentTo(ben.phone).length > 0) sentAt.push(s)
        yield* TestClock.adjust("4 seconds")
      }
      expect(sentAt[0]).toBe(32)
    }),
  )

  it.effect("a mention that waits for a retry stays one, and a new message gives it new tries", () =>
    Effect.gen(function* () {
      const { ann, ben, cid } = yield* team
      state.answers.set(ben.phone, { status: 503 })
      yield* send(ann.id, cid, `@${ben.handle} please review`)
      yield* pushNow
      yield* TestClock.adjust("30 seconds")
      yield* deliver()
      expect(yield* waiting(ben.phone)).toEqual([{ attempts: 2 }])
      yield* send(ann.id, cid, "and lunch")
      yield* fanOut()
      expect(yield* waiting(ben.phone)).toEqual([{ attempts: 0 }])
      state.answers.delete(ben.phone)
      yield* TestClock.adjust("2 minutes")
      yield* deliver()
      expect(sentTo(ben.phone).at(-1)).toMatchObject({ reason: "mention", unread: 2 })
    }),
  )

  it.effect("what joins a notification while it is being sent gets a wait of its own, and repeats nothing", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { ann, ben, chat } = yield* pair
      yield* send(ann.id, chat.id, "first")
      yield* fanOut()
      yield* TestClock.adjust("5 seconds")
      // Another runner's worker takes up a message in the middle of this send.
      state.onSend = Effect.gen(function* () {
        state.onSend = null
        yield* TestClock.adjust("1 second")
        yield* send(ann.id, chat.id, "second")
        yield* fanOut()
      }).pipe(Effect.provideContext(yield* Effect.context<never>()), Effect.orDie) as Effect.Effect<void>
      yield* deliver()
      expect(sentTo(ben.phone).map((n) => n.body)).toEqual(["first"])
      expect(yield* waiting(ben.phone)).toEqual([{ attempts: 0 }])
      yield* deliver()
      expect(sentTo(ben.phone)).toHaveLength(1)
      const [second] = yield* sql<{
        id: string
      }>`SELECT id FROM messages WHERE body = 'second' AND conversation_id = ${chat.id}`
      yield* (yield* MessageService).delete(ann.id, second!.id as Message["id"])
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      // The first was told already.
      expect(sentTo(ben.phone)).toHaveLength(1)
    }),
  )

  it.effect("a message that wasn't taken up yet is told once, by itself", () =>
    Effect.gen(function* () {
      const { ann, ben, chat } = yield* pair
      yield* send(ann.id, chat.id, "A")
      yield* fanOut()
      yield* TestClock.adjust("5 seconds")
      yield* send(ann.id, chat.id, "B")
      yield* deliver()
      yield* pushNow
      yield* pushNow
      expect(sentTo(ben.phone).map((n) => n.body)).toEqual(["A", "B"])
    }),
  )

  for (const [when, at] of [
    ["later", 0],
    ["at the same moment", -5_000],
    ["earlier", -60_000],
  ] as const)
    it.effect(`a message written ${when} and taken up during a send is told once, after it`, () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        const { ann, ben, chat } = yield* pair
        yield* TestClock.adjust("2 minutes")
        yield* send(ann.id, chat.id, "A")
        yield* fanOut()
        yield* TestClock.adjust("5 seconds")
        const b = yield* send(ann.id, chat.id, "B")
        // A send that began before another's can commit after it.
        yield* sql`UPDATE messages SET created_at = created_at + ${at} WHERE id = ${b.id}`
        const context = yield* Effect.context<SqlClient.SqlClient>()
        state.onSend = Effect.suspend(() => {
          state.onSend = null
          return fanOut().pipe(Effect.orDie, Effect.asVoid, Effect.provideContext(context))
        })
        yield* deliver()
        yield* pushNow
        yield* pushNow
        expect(sentTo(ben.phone).map((n) => n.body)).toEqual(["A", "B"])
      }),
    )

  it.effect("a message that joins during a send that fails brings new tries, even on the last one", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { ann, ben, chat } = yield* pair
      state.answers.set(ben.phone, { status: 503 })
      yield* send(ann.id, chat.id, "A")
      yield* fanOut()
      yield* sql`UPDATE push_deliveries SET attempts = ${MAX_ATTEMPTS - 1}
                 WHERE device_id IN (SELECT id FROM push_devices WHERE address = ${ben.phone})`
      yield* TestClock.adjust("5 seconds")
      yield* send(ann.id, chat.id, "B")
      const context = yield* Effect.context<SqlClient.SqlClient>()
      state.onSend = Effect.suspend(() => {
        state.onSend = null
        return fanOut().pipe(Effect.orDie, Effect.asVoid, Effect.provideContext(context))
      })
      yield* deliver()
      expect(yield* waiting(ben.phone)).toEqual([{ attempts: 0 }])
      state.answers.delete(ben.phone)
      yield* TestClock.adjust("1 hour")
      yield* deliver()
      expect(sentTo(ben.phone).at(-1)).toMatchObject({ body: "B", unread: 2 })
      expect(yield* waiting(ben.phone)).toEqual([])
    }),
  )

  it.effect("a push service that doesn't answer keeps nobody's new messages waiting", () =>
    Effect.gen(function* () {
      const { ann, ben, chat } = yield* pair
      const cat = yield* withPhone("Cat")
      yield* send(ann.id, chat.id, "stuck")
      yield* fanOut()
      yield* TestClock.adjust("5 seconds")
      const gate = yield* Deferred.make<void>()
      state.onSend = Deferred.await(gate)
      const loops = yield* pushLoops.pipe(Effect.forkChild)
      yield* waitFor(
        Effect.sync(() => sentTo(ben.phone)),
        (n) => n.length === 1,
      )
      yield* send(ann.id, (yield* openChat(ann, cat)).id, "for Cat")
      yield* waitFor(waiting(cat.phone), (r) => r.length === 1)
      expect(yield* waiting(ben.phone)).toEqual([{ attempts: 1 }])
      state.onSend = null
      yield* Deferred.succeed(gate, undefined)
      yield* waitFor(waiting(ben.phone), (r) => r.length === 0)
      yield* Fiber.interrupt(loops)
    }),
  )

  it.effect("one loop's failures don't stop it or the other; stopping ends both", () =>
    Effect.gen(function* () {
      const runs = { failing: 0, fine: 0 }
      const step = (name: keyof typeof runs) => Effect.sync(() => ++runs[name])
      const both = yield* Effect.all(
        [
          loop("failing", step("failing").pipe(Effect.andThen(Effect.die("broken")))),
          loop("fine", step("fine").pipe(Effect.as(0))),
        ],
        { concurrency: "unbounded", discard: true },
      ).pipe(Effect.forkChild)
      yield* waitFor(
        Effect.sync(() => ({ ...runs })),
        (r) => r.failing >= 2 && r.fine >= 2,
      )
      yield* Fiber.interrupt(both)
      const then = { ...runs }
      yield* Effect.promise(() => Bun.sleep(2_500))
      expect(runs).toEqual(then)
    }),
  )

  it.effect("one person's many notifications leave room for others, and are taken in turns", () =>
    Effect.gen(function* () {
      const ben = yield* withPhone("Ben")
      const dan = yield* withPhone("Dan")
      const ann = yield* person("Ann")
      for (let i = 0; i < MAX_PER_PERSON + 2; i++) {
        const other = yield* person(`Friend${i}`)
        yield* send(other.id, (yield* openChat(other, ben)).id, `from ${i}`)
      }
      yield* send(ann.id, (yield* openChat(ann, dan)).id, "for Dan")
      yield* fanOut()
      yield* TestClock.adjust("5 seconds")
      yield* deliver()
      expect(sentTo(ben.phone)).toHaveLength(MAX_PER_PERSON)
      expect(sentTo(dan.phone)).toHaveLength(1)
      yield* deliver()
      expect(sentTo(ben.phone)).toHaveLength(MAX_PER_PERSON + 2)
    }),
  )

  it("waits longer each time, and as long as the service asks, up to an hour", () => {
    expect([1, 2, 3, 4].map((n) => retryDelay(n, 0))).toEqual([30_000, 120_000, 480_000, 1_920_000])
    expect(retryDelay(1, 90_000)).toBe(90_000)
    expect(retryDelay(1, 86_400_000)).toBe(3_600_000)
  })

  it.effect("tries again when the service is busy or can't be reached; a new message rides along", () =>
    Effect.gen(function* () {
      const { ann, ben, chat } = yield* pair
      state.answers.set(ben.phone, { status: 503 })
      yield* send(ann.id, chat.id, "first")
      yield* pushNow
      expect(sentTo(ben.phone)).toHaveLength(1)
      state.answers.set(ben.phone, "unreachable")
      yield* TestClock.adjust("30 seconds")
      yield* deliver()
      expect(sentTo(ben.phone)).toHaveLength(2)
      state.answers.delete(ben.phone)
      yield* send(ann.id, chat.id, "second")
      yield* pushNow
      // The retry's time stands: a new message doesn't hurry it.
      expect(sentTo(ben.phone)).toHaveLength(2)
      yield* TestClock.adjust("2 minutes")
      yield* deliver()
      expect(sentTo(ben.phone).at(-1)).toMatchObject({ body: "second", unread: 2 })
      expect(yield* waiting(ben.phone)).toEqual([])
    }),
  )

  it.effect(`gives up after ${MAX_ATTEMPTS} tries`, () =>
    Effect.gen(function* () {
      const { ann, ben, chat } = yield* pair
      state.answers.set(ben.phone, { status: 500 })
      yield* send(ann.id, chat.id, "hi")
      yield* pushNow
      for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
        yield* TestClock.adjust("40 minutes")
        yield* deliver()
      }
      expect(sentTo(ben.phone)).toHaveLength(MAX_ATTEMPTS)
      expect(yield* waiting(ben.phone)).toEqual([])
    }),
  )

  it.effect("a restart loses nothing: what a stopped server had taken is sent again, unless it is old news", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { ann, ben, chat } = yield* pair
      const t = yield* Effect.clockWith((c) => c.currentTimeMillis)
      yield* send(ann.id, chat.id, "before the crash")
      // Taken and never finished, in both steps.
      yield* sql`UPDATE push_events SET attempts = 1, due_at = ${t + 120_000}`
      yield* fanOut()
      expect(yield* waiting(ben.phone)).toEqual([])
      yield* TestClock.adjust("2 minutes")
      yield* fanOut()
      yield* sql`UPDATE push_deliveries SET attempts = 1, due_at = ${t + 300_000}`
      yield* TestClock.adjust("3 minutes")
      yield* deliver()
      expect(sentTo(ben.phone)).toMatchObject([{ body: "before the crash" }])
      yield* send(ann.id, chat.id, "yesterday")
      yield* TestClock.adjust(MAX_AGE_MS + 1)
      yield* pushNow
      expect(sentTo(ben.phone)).toHaveLength(1)
    }),
  )

  it.effect("logs name the device and the status, never the text, a person or the address", () =>
    Effect.gen(function* () {
      const { ann, ben, chat } = yield* pair
      state.answers.set(ben.phone, { status: 400, body: "swordfish refused" })
      const lines: Array<string> = []
      const logger = Logger.make((entry) => {
        lines.push(Logger.formatJson.log(entry))
      })
      yield* send(ann.id, chat.id, "The password is swordfish")
      yield* pushNow.pipe(Effect.provide(Logger.layer([logger])))
      const log = lines.join("\n")
      expect(log).toContain("A notification was refused")
      for (const secret of ["swordfish", "Ann", ben.phone]) expect(log).not.toContain(secret)
    }),
  )
})
