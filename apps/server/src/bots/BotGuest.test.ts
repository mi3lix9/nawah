import { it } from "@effect/vitest"
import { levelAtLeast, type BotId, type GuestAccess, Message, T3RequestId, TurnEvent, TurnId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient, Statement } from "effect/sql"
import { expect } from "vitest"
import { as, botWorld, everything, turnStates, until, waitFor, promptBody } from "../../test/bots.ts"
import { flush, groupWith, person, send, TestApp } from "../../test/support.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { BlocksService } from "../people/BlocksService.ts"
import { ContactsService } from "../people/ContactsService.ts"
import { BotAccess } from "../permissions/BotAccess.ts"
import { MessageService } from "../messages/MessageService.ts"
import { Bot } from "./Bot.ts"
import { BotService } from "./BotService.ts"

const done =
  (t: string) =>
  (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text: t })

type World = Effect.Success<ReturnType<typeof botWorld>>

/** An entity round trip returns after everything sent to the Bot before was handled. */
const settle = (botId: World["bot"]["id"]) =>
  Effect.flatMap(Bot.client, (client) =>
    client(botId).TurnEvent({ event: { _tag: "Text", turnId: "t_none" as TurnId, text: "" } }),
  ).pipe(Effect.orDie, Effect.andThen(flush))

const setAccess = (w: World, guestAccess: GuestAccess) =>
  Effect.flatMap(BotService, (bots) =>
    bots.update(w.owner.id, w.bot.id, {
      displayName: w.bot.displayName,
      replyIn: w.bot.replyIn,
      runtimeMode: w.bot.runtimeMode,
      model: w.bot.model,
      guestAccess,
    }),
  )

/** A Bot (its own owner and computer) that is in none of the room's conversations, and a room of two strangers to it. */
const guestWorld = (access: GuestAccess, replyIn: "mention" | "mention-or-reply" = "mention") =>
  Effect.gen(function* () {
    const w = yield* botWorld(replyIn)
    yield* setAccess(w, access)
    const { people, rooms, group } = yield* groupWith(["cat", "dan"])
    return { ...w, cat: people[0]!, dan: people[1]!, group, cid: rooms[0]!.conversationId }
  })

const sql = Effect.service(SqlClient.SqlClient)
const forbidden = <A, E extends { _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.flip(self).pipe(Effect.map((e) => e._tag))

it.layer(TestApp, { timeout: 120_000 })("Bot guest mode", (it) => {
  it.effect("everyone: a stranger summons a Bot that isn't in the room; it answers in a thread, as a guest", () =>
    Effect.gen(function* () {
      const { bot, fake, cat, dan, cid } = yield* guestWorld("everyone")
      const db = yield* sql
      const trigger = yield* send(cat.id, cid, `@${bot.handle} hello`)
      expect(trigger.mentions.map((m) => m.memberId)).toEqual([bot.id])
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, done("hi cat"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")

      const reply = (yield* everything(dan, cid)).find((m: Message) => m.kind === "bot-reply")!
      expect(reply).toMatchObject({ authorId: bot.id, body: "hi cat", threadRootId: trigger.id, streaming: false })
      const [turn] = yield* db<{ guest: boolean }>`SELECT guest FROM bot_turns WHERE bot_id = ${bot.id}`
      expect(turn!.guest).toBe(true)
      const member = yield* db`SELECT 1 FROM participants WHERE conversation_id = ${cid} AND member_id = ${bot.id}`
      expect(member).toHaveLength(0)
    }),
  )

  it.effect("it also works in a person-to-person chat", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      yield* setAccess(w, "everyone")
      const [cat, dan] = [yield* person("cat"), yield* person("dan")]
      const chat = yield* (yield* ConversationService).openChat(cat.id, dan.id)
      const trigger = yield* send(dan.id, chat.id, `@${w.bot.handle} hello`)
      expect(trigger.mentions).toHaveLength(1)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
    }),
  )

  it.effect("groups: someone who shares a Group with the owner summons it; a stranger gets plain text", () =>
    Effect.gen(function* () {
      const w = yield* guestWorld("groups")
      const groups = yield* GroupService
      // cat joins a Group with the owner; dan does not.
      const { group, room } = yield* groups.create(w.owner.id, "Owners", "general", [])
      const invite = yield* groups.createInvite(w.owner.id, group.id, 3_600_000, null)
      yield* groups.join(w.cat.id, invite.code)
      const ok = yield* send(w.cat.id, room.conversationId, `@${w.bot.handle} hi`)
      expect(ok.mentions).toHaveLength(1)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      yield* w.fake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")

      const denied = yield* send(w.dan.id, w.cid, `@${w.bot.handle} hi`)
      expect(denied.mentions).toEqual([])
      yield* settle(w.bot.id)
      expect(w.fake.starts()).toHaveLength(1)
      expect(yield* turnStates(w.bot.id)).toEqual(["completed"])
      // The owner themself, in a room they are in, with the Bot not a member.
      const own = yield* send(w.owner.id, room.conversationId, `@${w.bot.handle} again`)
      expect(own.mentions).toHaveLength(1)
    }),
  )

  it.effect("off (the default): the handle is plain text and nothing runs", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      expect(w.bot.guestAccess).toBe("off")
      const { people, rooms } = yield* groupWith(["cat", "dan"])
      const msg = yield* send(people[0]!.id, rooms[0]!.conversationId, `@${w.bot.handle} hi`)
      expect(msg.mentions).toEqual([])
      yield* settle(w.bot.id)
      expect(w.fake.starts()).toHaveLength(0)
      expect(yield* turnStates(w.bot.id)).toEqual([])
    }),
  )

  it.effect("never in another Bot's own chat, and a Bot's message never summons a guest", () =>
    Effect.gen(function* () {
      const guest = yield* botWorld()
      yield* setAccess(guest, "everyone")
      const other = yield* botWorld()
      const inChat = yield* send(other.owner.id, other.chat.id, `@${guest.bot.handle} hi`)
      expect(inChat.mentions).toEqual([])
      yield* settle(guest.bot.id)
      expect(guest.fake.starts()).toHaveLength(0)

      // `other` is a member of a room; its own message mentioning the guest Bot resolves to nothing.
      const groups = yield* GroupService
      const { group, room } = yield* groups.create(other.owner.id, "Team", "general", [])
      yield* groups.addBot(other.owner.id, group.id, other.bot.id)
      const fromBot = yield* (yield* MessageService).send({
        conversationId: room.conversationId,
        authorId: other.bot.id,
        body: `@${guest.bot.handle} hi`,
        clientId: null,
        threadRootId: null,
        alsoSentToRoom: false,
        kind: "bot-reply",
      })
      expect(fromBot.mentions).toEqual([])
    }),
  )

  it.effect("at most 3 guest Bots resolve per message", () =>
    Effect.gen(function* () {
      const worlds = yield* Effect.forEach([1, 2, 3, 4], () => botWorld())
      for (const w of worlds) yield* setAccess(w, "everyone")
      const { people, rooms } = yield* groupWith(["cat", "dan"])
      const handles = worlds.map((w) => `@${w.bot.handle}`)
      const msg = yield* send(people[0]!.id, rooms[0]!.conversationId, `${handles.join(" ")} go`)
      expect(msg.mentions.map((m) => m.memberId)).toEqual(worlds.slice(0, 3).map((w) => w.bot.id))
    }),
  )

  it.effect("the prompt is the trigger and the message it quotes, not the room's history", () =>
    Effect.gen(function* () {
      const { bot, fake, cat, dan, cid } = yield* guestWorld("everyone")
      const question = yield* send(dan.id, cid, "what is the answer?")
      yield* send(dan.id, cid, "unrelated chatter")
      yield* send(cat.id, cid, `@${bot.handle} explain`, { replyToId: question.id })
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(promptBody(fake.starts()[0]!.text)).toBe(`dan: what is the answer?\n\ncat: @${bot.handle} explain`)
      yield* fake.emit(bot.id, done("42"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")

      // No quote: just the trigger.
      yield* send(cat.id, cid, `@${bot.handle} again`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(promptBody(fake.starts()[1]!.text)).toBe(`cat: @${bot.handle} again`)
    }),
  )

  it.effect("a guest turn sends T3 only the trigger and its quote: no thread root, no room name", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      yield* setAccess(w, "everyone")
      const { people, rooms } = yield* groupWith(["cat", "dan"], ["warroom-77"])
      const cid = rooms[0]!.conversationId
      const root = yield* send(people[1]!.id, cid, "SECRET-ROOT launch codes")
      yield* send(people[0]!.id, cid, `@${w.bot.handle} hello`, { threadRootId: root.id })
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      const start = w.fake.starts()[0]!
      const sent = JSON.stringify([start.title, start.titleSeed, start.text])
      expect(sent).not.toContain("SECRET-ROOT")
      expect(sent).not.toContain("warroom-77")
    }),
  )

  it.effect("mention-or-reply does not follow a thread for a Bot that isn't a member", () =>
    Effect.gen(function* () {
      const { bot, fake, cat, dan, cid } = yield* guestWorld("everyone", "mention-or-reply")
      const trigger = yield* send(cat.id, cid, `@${bot.handle} hello`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, done("hi"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      yield* send(dan.id, cid, "thanks", { threadRootId: trigger.id })
      yield* settle(bot.id)
      expect(fake.starts()).toHaveLength(1)
      expect(yield* turnStates(bot.id)).toEqual(["completed"])
    }),
  )

  it.effect("guestAccess is the owner's to change; bots.guests lists only who the caller may summon here", () =>
    Effect.gen(function* () {
      const { people, rooms, group } = yield* groupWith(["cat", "dan"])
      const cat = people[0]
      const cid = rooms[0]!.conversationId
      const everyone = yield* botWorld()
      const off = yield* botWorld()
      const groupsOnly = yield* botWorld()
      const member = yield* botWorld()
      yield* setAccess(everyone, "everyone")
      yield* setAccess(groupsOnly, "groups")
      yield* setAccess(member, "everyone")
      const groups = yield* GroupService
      const invite = yield* groups.createInvite(cat!.id, group.id, 3_600_000, null)
      yield* groups.join(member.owner.id, invite.code)
      yield* groups.addBot(member.owner.id, group.id, member.bot.id)

      const h = yield* as(cat!.id)
      expect(
        yield* forbidden(
          h["bots.update"]({
            botId: everyone.bot.id,
            displayName: "x",
            replyIn: "mention",
            runtimeMode: "auto",
            model: null,
            guestAccess: "everyone",
          }),
        ),
      ).toBe("Forbidden")

      const all = yield* h["bots.guests"]({ conversationId: cid, query: "", limit: 20 })
      const ids = all.map((b) => b.bot.id)
      expect(ids).toContain(everyone.bot.id)
      expect(ids).not.toContain(off.bot.id)
      expect(ids).not.toContain(groupsOnly.bot.id)
      const byPrefix = yield* h["bots.guests"]({
        conversationId: cid,
        query: everyone.bot.handle.slice(0, 6).toUpperCase(),
        limit: 20,
      })
      expect(byPrefix.map((b) => b.bot.id)).toContain(everyone.bot.id)
      expect(yield* h["bots.guests"]({ conversationId: cid, query: "zzzz-nothing", limit: 20 })).toEqual([])
      expect(yield* h["bots.guests"]({ conversationId: cid, query: "", limit: 1 })).toHaveLength(1)
      // Not a member of the room: Forbidden.
      const outsider = yield* person("eve")
      expect(
        yield* forbidden((yield* as(outsider.id))["bots.guests"]({ conversationId: cid, query: "", limit: 5 })),
      ).toBe("Forbidden")
    }),
  )

  it.effect("bots.guests answers the same as BotAccess for every Bot, in a constant number of queries", () =>
    Effect.gen(function* () {
      const { people, rooms, group } = yield* groupWith(["cat"])
      const cat = people[0]!
      const cid = rooms[0]!.conversationId
      const sql = yield* SqlClient.SqlClient
      const access = yield* BotAccess
      const groups = yield* GroupService
      const contactsOf = yield* ContactsService
      const make = (g: GuestAccess) =>
        Effect.gen(function* () {
          const w = yield* botWorld()
          yield* setAccess(w, g)
          return w
        })
      const grant = (w: World, kind: "person" | "group", id: string, level: string) =>
        sql`INSERT INTO bot_grants (bot_id, subject_kind, subject_id, level, "by", created_at)
            VALUES (${w.bot.id}, ${kind}, ${id}, ${level}, ${w.owner.id}, 0)`
      const everyone = yield* make("everyone")
      const contacts = yield* make("contacts")
      const inContacts = yield* make("contacts")
      yield* contactsOf.add(inContacts.owner.id, cat.id, null)
      const shared = yield* make("groups")
      const invite = yield* groups.createInvite(cat.id, group.id, 3_600_000, null)
      yield* groups.join(shared.owner.id, invite.code)
      const off = yield* make("off")
      const offGranted = yield* make("off")
      yield* grant(offGranted, "person", cat.id, "trusted")
      const blockedGrant = yield* make("everyone")
      yield* grant(blockedGrant, "person", cat.id, "blocked")
      const ownerBlocked = yield* make("everyone")
      yield* grant(ownerBlocked, "person", cat.id, "trusted")
      yield* (yield* BlocksService).add(ownerBlocked.owner.id, cat.id)
      const groupGranted = yield* make("contacts")
      yield* grant(groupGranted, "group", group.id, "user")
      const groupBlocked = yield* make("everyone")
      yield* grant(groupBlocked, "group", group.id, "blocked")
      const all = [
        everyone,
        contacts,
        inContacts,
        shared,
        off,
        offGranted,
        blockedGrant,
        ownerBlocked,
        groupGranted,
        groupBlocked,
      ]

      const h = yield* as(cat.id)
      const listed = new Set(
        (yield* h["bots.guests"]({ conversationId: cid, query: "", limit: 50 })).map((b) => b.bot.id),
      )
      for (const w of all) {
        const level = yield* access.levelOf(w.bot.id as BotId, cat.id, "guest", null)
        expect(listed.has(w.bot.id), `${w.bot.handle} at ${level}`).toBe(levelAtLeast(level, "user"))
      }
      expect([everyone, inContacts, shared, groupGranted].every((w) => listed.has(w.bot.id))).toBe(true)

      const count = (query: string) =>
        Effect.gen(function* () {
          let queries = 0
          yield* h["bots.guests"]({ conversationId: cid, query, limit: 50 }).pipe(
            Effect.provideService(Statement.CurrentTransformer, (self) =>
              Effect.sync(() => {
                queries++
                return self
              }),
            ),
          )
          return queries
        })
      const many = yield* count("")
      const one = yield* count(everyone.bot.handle)
      expect(many).toBe(one)
      expect(many).toBeLessThanOrEqual(6)
    }),
  )

  it.effect("ConversationMembers.guests lists a Bot after it answered, in the room and in a chat's home row", () =>
    Effect.gen(function* () {
      const w = yield* guestWorld("everyone")
      yield* send(w.cat.id, w.cid, `@${w.bot.handle} hello`)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      yield* w.fake.emit(w.bot.id, done("hi"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")
      const conversations = yield* ConversationService
      const got = yield* conversations.get(w.dan.id, w.cid)
      expect(got.members.guests.map((g) => g.bot.id)).toEqual([w.bot.id])
      expect(got.members.bots).toEqual([])

      const chat = yield* conversations.openChat(w.cat.id, w.dan.id)
      expect((yield* conversations.get(w.cat.id, chat.id)).members.guests).toEqual([])
      yield* send(w.cat.id, chat.id, `@${w.bot.handle} in chat`)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
      const row = (yield* conversations.home(w.dan.id)).find(
        (r) => r.type === "conversation" && r.conversation.id === chat.id,
      )
      expect(row?.type === "conversation" && row.members.guests.map((g) => g.bot.id)).toEqual([w.bot.id])
    }),
  )

  it.effect("home rows list guests per chat: the cap is not shared by 50+ chats", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const db = yield* sql
      const me = yield* person("me")
      const conversations = yield* ConversationService
      const chats = yield* Effect.forEach(
        Array.from({ length: 55 }, (_, i) => `u${i}`),
        (n) => Effect.flatMap(person(n), (p) => conversations.openChat(me.id, p.id)),
      )
      for (const [i, c] of chats.entries())
        yield* db`INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, state, guest, connector_id, started_at)
                  VALUES (${`t_g${i}`}, ${w.bot.id}, ${c.id}, 'm_x', 'completed', true, ${w.connectorId}, ${i})`
      const rows = (yield* conversations.home(me.id)).flatMap((r) => (r.type === "conversation" ? [r] : []))
      expect(rows).toHaveLength(55)
      expect(rows.filter((r) => r.members.guests.length === 1)).toHaveLength(55)
    }),
  )

  it.effect("the owner decides a guest turn's approval without being in the conversation; others can't", () =>
    Effect.gen(function* () {
      const w = yield* guestWorld("everyone")
      yield* send(w.cat.id, w.cid, `@${w.bot.handle} run it`)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      yield* w.fake.emit(w.bot.id, (turnId) => ({
        _tag: "ApprovalRequested",
        turnId,
        requestId: "req-1" as T3RequestId,
        tool: "command",
        summary: "echo hi",
        detail: null,
      }))
      const owner = yield* as(w.owner.id)
      const [approval] = yield* waitFor(owner["approvals.pending"](), (a) => a.length === 1)
      expect(approval).toMatchObject({ conversationId: w.cid, state: "pending" })
      // The card is in the room for those who are there.
      expect((yield* everything(w.dan, w.cid)).find((m) => m.kind === "approval")).toMatchObject({
        body: "Needs approval",
      })

      expect(
        yield* forbidden(
          (yield* as(w.cat.id))["approvals.decide"]({ approvalId: approval!.id, decision: "allow-once" }),
        ),
      ).toBe("Forbidden")
      const decided = yield* owner["approvals.decide"]({ approvalId: approval!.id, decision: "allow-once" })
      expect(decided).toMatchObject({ state: "allowed", decidedBy: w.owner.id })
      expect(w.fake.commands.find((c) => c._tag === "Respond")).toMatchObject({ decision: "accept" })
      yield* w.fake.emit(w.bot.id, done("ran"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")
    }),
  )
})
