import { it } from "@effect/vitest"
import { DEFAULT_LEVEL_CAPS, type BotId, type TurnEvent, type TurnId } from "@nawah/contracts"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { as, botWorld, everything, turnStates, until, waitFor } from "../../test/bots.ts"
import { flush, person, send, TestApp } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { Bot } from "./Bot.ts"
import { BotService } from "./BotService.ts"

const done =
  (t: string) =>
  (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text: t })

/** An entity round trip returns after everything sent to the Bot before was handled. */
const settle = (botId: BotId) =>
  Effect.flatMap(Bot.client, (client) =>
    client(botId).TurnEvent({ event: { _tag: "Text", turnId: "t_none" as TurnId, text: "" } }),
  ).pipe(Effect.orDie, Effect.andThen(flush))

/** The owner, a Bot in a Group room with ben (a plain member), and a second person dan outside the Group. */
const roomWorld = () =>
  Effect.gen(function* () {
    const w = yield* botWorld()
    const groups = yield* GroupService
    const ben = yield* person("ben")
    const dan = yield* person("dan")
    const { group, room } = yield* groups.create(w.owner.id, "Team", "general", [ben.id])
    yield* groups.addBot(w.owner.id, group.id, w.bot.id)
    return { ...w, ben, dan, group, room, cid: room.conversationId }
  })
type World = Effect.Success<ReturnType<typeof roomWorld>>

const update = (w: World, change: Record<string, unknown>) =>
  Effect.flatMap(BotService, (bots) =>
    bots.update(w.owner.id, w.bot.id, {
      displayName: w.bot.displayName,
      replyIn: w.bot.replyIn,
      runtimeMode: w.bot.runtimeMode,
      model: w.bot.model,
      ...change,
    }),
  )

const sql = Effect.service(SqlClient.SqlClient)
const tag = <A, E extends { _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.flip(self).pipe(Effect.map((e) => e._tag))

const ask = (w: World, who: { id: string }, text = "hello") => send(who.id as never, w.cid, `@${w.bot.handle} ${text}`)

it.layer(TestApp, { timeout: 120_000 })("Bot access: who may start a turn", (it) => {
  it.effect("members (the default): a member is a user, and the turn runs at the user's cap", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* ask(w, w.ben)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      // The Bot is set to "auto"; a user's cap is "approval-required".
      expect(w.fake.starts()[0]!.runtimeMode).toBe("approval-required")
      yield* w.fake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")
      yield* ask(w, w.owner, "again")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
      expect(w.fake.starts()[1]!.runtimeMode).toBe("auto")
    }),
  )

  it.effect("trusted: the cap leaves the Bot's own mode, unless the cap is stricter", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      const h = yield* as(w.owner.id)
      yield* h["bots.setGrant"]({ botId: w.bot.id, subjectKind: "person", subjectId: w.ben.id, level: "trusted" })
      yield* ask(w, w.ben)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      expect(w.fake.starts()[0]!.runtimeMode).toBe("auto")
      yield* w.fake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")
      yield* update(w, {
        levelCaps: {
          ...DEFAULT_LEVEL_CAPS,
          trusted: { ...DEFAULT_LEVEL_CAPS.trusted, runtimeMode: "auto-accept-edits" },
        },
      })
      yield* ask(w, w.ben, "again")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
      expect(w.fake.starts()[1]!.runtimeMode).toBe("auto-accept-edits")
    }),
  )

  it.effect("owner-only use: a request, answered once, always or declined", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      const db = yield* sql
      yield* update(w, { useAccess: "owner" })
      const trigger = yield* ask(w, w.ben)
      yield* settle(w.bot.id)
      // The message is sent, nothing runs, and a notice sits under it.
      expect(w.fake.starts()).toHaveLength(0)
      const notice = (yield* everything(w.ben, w.cid)).find((m) => m.kind === "bot-request")!
      expect(notice).toMatchObject({ authorId: w.bot.id, threadRootId: trigger.id })
      expect(notice.body).toMatch(/^Asked ann to use @/)
      const owner = yield* as(w.owner.id)
      const open = yield* owner["bots.requests"]()
      expect(open).toHaveLength(1)
      expect(open[0]).toMatchObject({ id: notice.ref, personId: w.ben.id, state: "open", triggerMessageId: trigger.id })
      const items = yield* (yield* InboxService).list(w.owner.id, null, 20)
      expect(items.find((i) => i.kind === "bot-request")).toMatchObject({ requestId: open[0]!.id, actorId: w.ben.id })

      // A second mention while the first is open adds no second request.
      yield* ask(w, w.ben, "hello?")
      yield* settle(w.bot.id)
      expect(yield* owner["bots.requests"]()).toHaveLength(1)
      expect(
        (yield* db<{ n: number }>`SELECT count(*)::int AS n FROM bot_requests WHERE bot_id = ${w.bot.id}`)[0]!.n,
      ).toBe(1)

      // Only the owner answers.
      const ben = yield* as(w.ben.id)
      expect(yield* tag(ben["bots.answerRequest"]({ requestId: open[0]!.id, answer: "once" }))).toBe("Forbidden")

      // Once: that turn runs, the next mention asks again.
      const answered = yield* owner["bots.answerRequest"]({ requestId: open[0]!.id, answer: "once" })
      expect(answered.state).toBe("allowed")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      expect(w.fake.starts()[0]!.runtimeMode).toBe("approval-required")
      expect((yield* everything(w.ben, w.cid)).find((m) => m.id === notice.id)!.body).toBe("Allowed")
      // Answered twice: Conflict.
      expect(yield* tag(owner["bots.answerRequest"]({ requestId: open[0]!.id, answer: "decline" }))).toBe("Conflict")
      yield* w.fake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")
      expect(yield* owner["bots.grants"]({ botId: w.bot.id })).toEqual([])

      yield* ask(w, w.ben, "third")
      yield* settle(w.bot.id)
      const [second] = yield* owner["bots.requests"]()
      expect(second).toBeDefined()
      // Decline ends it.
      expect((yield* owner["bots.answerRequest"]({ requestId: second!.id, answer: "decline" })).state).toBe("declined")
      yield* settle(w.bot.id)
      expect(w.fake.starts()).toHaveLength(1)

      // Always: a grant at `user`, then the turn runs, and later mentions need no request. A grant opens nothing
      // while use is owner-only, so the owner moves to "granted" (only people with a grant) first.
      yield* update(w, { useAccess: "granted" })
      yield* ask(w, w.ben, "fourth")
      yield* settle(w.bot.id)
      const [third] = yield* owner["bots.requests"]()
      yield* owner["bots.answerRequest"]({ requestId: third!.id, answer: "always" })
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
      expect(yield* owner["bots.grants"]({ botId: w.bot.id })).toMatchObject([
        { subjectKind: "person", subjectId: w.ben.id, level: "user", subjectName: "ben" },
      ])
      yield* w.fake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.at(-1) === "completed")
      yield* ask(w, w.ben, "fifth")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 3,
      )
      expect(yield* owner["bots.requests"]()).toEqual([])
    }),
  )

  it.effect("a request expires after 24 hours, and then can't be answered", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* update(w, { useAccess: "owner" })
      yield* ask(w, w.ben)
      yield* settle(w.bot.id)
      const owner = yield* as(w.owner.id)
      const [open] = yield* owner["bots.requests"]()
      yield* TestClock.adjust("25 hours")
      expect(yield* tag(owner["bots.answerRequest"]({ requestId: open!.id, answer: "once" }))).toBe("Conflict")
      expect(yield* owner["bots.requests"]()).toEqual([])
      const notice = (yield* everything(w.ben, w.cid)).find((m) => m.kind === "bot-request")!
      expect(notice.body).toBe("Request expired")
      // Asking again opens a fresh one.
      yield* ask(w, w.ben, "still there?")
      yield* settle(w.bot.id)
      expect(yield* owner["bots.requests"]()).toHaveLength(1)
      expect(w.fake.starts()).toHaveLength(0)
    }),
  )

  it.effect("granted: only people with a grant; a blocked grant ends it silently", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* update(w, { useAccess: "granted" })
      const owner = yield* as(w.owner.id)
      yield* owner["bots.setGrant"]({ botId: w.bot.id, subjectKind: "person", subjectId: w.ben.id, level: "user" })
      yield* ask(w, w.ben)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      yield* w.fake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")

      // Blocked: no turn, no request, no notice.
      yield* owner["bots.setGrant"]({ botId: w.bot.id, subjectKind: "person", subjectId: w.ben.id, level: "blocked" })
      const before = (yield* everything(w.ben, w.cid)).length
      yield* ask(w, w.ben, "let me in")
      yield* settle(w.bot.id)
      expect(w.fake.starts()).toHaveLength(1)
      expect(yield* owner["bots.requests"]()).toEqual([])
      expect((yield* everything(w.ben, w.cid)).length).toBe(before + 1)
    }),
  )

  it.effect("UseBots denied in the room stops a turn whatever the level", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      const db = yield* sql
      const owner = yield* as(w.owner.id)
      yield* owner["bots.setGrant"]({ botId: w.bot.id, subjectKind: "person", subjectId: w.ben.id, level: "trusted" })
      // UseBots is bit 17 of @everyone's permissions.
      yield* db`UPDATE group_roles SET permissions = permissions & ~(1::bigint << 17) WHERE group_id = ${w.group.id} AND everyone`
      const msg = yield* ask(w, w.ben)
      expect(msg.mentions).toEqual([])
      yield* settle(w.bot.id)
      expect(w.fake.starts()).toHaveLength(0)
    }),
  )

  it.effect("a group grant counts for its members only", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* update(w, { useAccess: "granted" })
      const owner = yield* as(w.owner.id)
      yield* owner["bots.setGrant"]({ botId: w.bot.id, subjectKind: "group", subjectId: w.group.id, level: "user" })
      expect((yield* owner["bots.grants"]({ botId: w.bot.id }))[0]).toMatchObject({ subjectName: "Team" })
      yield* ask(w, w.ben)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
    }),
  )

  it.effect("turnsPerHour: past the cap the Bot says when to come back, and starts nothing", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* update(w, {
        levelCaps: { ...DEFAULT_LEVEL_CAPS, user: { ...DEFAULT_LEVEL_CAPS.user, turnsPerHour: 1 } },
      })
      yield* ask(w, w.ben)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      yield* w.fake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")
      yield* TestClock.adjust("20 minutes")
      yield* ask(w, w.ben, "more")
      yield* settle(w.bot.id)
      expect(w.fake.starts()).toHaveLength(1)
      const busy = (yield* everything(w.ben, w.cid)).find((m) => m.kind === "system")!
      expect(busy.body).toBe(`@${w.bot.handle} is busy for you. Try again in 40 min`)
      // Owner turns are never capped; an hour later the cap frees.
      yield* ask(w, w.owner, "owner here")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
      yield* w.fake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.at(-1) === "completed")
      yield* TestClock.adjust("41 minutes")
      yield* ask(w, w.ben, "now")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 3,
      )
    }),
  )

  it.effect("paused: only the owner's turns run", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      yield* update(w, { paused: true })
      yield* ask(w, w.ben)
      yield* settle(w.bot.id)
      expect(w.fake.starts()).toHaveLength(0)
      const notice = (yield* everything(w.ben, w.cid)).find((m) => m.kind === "system")!
      expect(notice.body).toBe(`@${w.bot.handle} is paused`)
      yield* ask(w, w.owner)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
    }),
  )

  it.effect("Bot Chats for other people: chatAccess, each person's own chat, the owner isn't in it", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      const db = yield* sql
      const ben = yield* as(w.ben.id)
      expect(yield* tag(ben["bots.openChat"]({ botId: w.bot.id }))).toBe("Forbidden")
      yield* update(w, { chatAccess: "granted" })
      expect(yield* tag(ben["bots.openChat"]({ botId: w.bot.id }))).toBe("Forbidden")
      const owner = yield* as(w.owner.id)
      yield* owner["bots.setGrant"]({ botId: w.bot.id, subjectKind: "person", subjectId: w.ben.id, level: "user" })
      const chat = yield* ben["bots.openChat"]({ botId: w.bot.id })
      expect(chat.kind).toBe("bot-chat")
      expect(chat.id).not.toBe(w.chat.id)
      const members = yield* db<{
        memberId: string
      }>`SELECT member_id FROM participants WHERE conversation_id = ${chat.id}`
      expect(members.map((m) => m.memberId).sort()).toEqual([w.ben.id, w.bot.id].sort())
      yield* send(w.ben.id, chat.id, "hi from my chat")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      const [turn] = yield* db<{
        level: string
        askerId: string
      }>`SELECT level, asker_id FROM bot_turns WHERE bot_id = ${w.bot.id}`
      expect(turn).toEqual({ level: "user", askerId: w.ben.id })
      // dan has no grant: everyone opens it once chatAccess says so, and a stranger without grants gets nothing before that.
      const dan = yield* as(w.dan.id)
      expect(yield* tag(dan["bots.openChat"]({ botId: w.bot.id }))).toBe("Forbidden")
      yield* update(w, { chatAccess: "everyone" })
      expect((yield* dan["bots.openChat"]({ botId: w.bot.id })).kind).toBe("bot-chat")
    }),
  )

  it.effect("the owner's RPCs: grants, requests and Activity belong to the owner alone", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      const owner = yield* as(w.owner.id)
      const ben = yield* as(w.ben.id)
      const grant = { botId: w.bot.id, subjectKind: "person", subjectId: w.dan.id, level: "user" } as const
      expect(yield* tag(ben["bots.setGrant"](grant))).toBe("Forbidden")
      expect(yield* tag(ben["bots.grants"]({ botId: w.bot.id }))).toBe("Forbidden")
      expect(yield* tag(ben["bots.removeGrant"]({ botId: w.bot.id, subjectKind: "person", subjectId: w.dan.id }))).toBe(
        "Forbidden",
      )
      expect(yield* tag(ben["bots.activity"]({ botId: w.bot.id, before: null, limit: 10 }))).toBe("Forbidden")
      expect(yield* tag(owner["bots.setGrant"]({ ...grant, subjectId: "p_nobody" }))).toBe("NotFound")
      expect(yield* tag(owner["bots.setGrant"]({ ...grant, subjectId: w.owner.id }))).toBe("Invalid")
      expect(yield* tag(owner["bots.setGrant"]({ ...grant, subjectKind: "group", subjectId: "g_nobody" }))).toBe(
        "NotFound",
      )
      yield* owner["bots.setGrant"](grant)
      yield* owner["bots.setGrant"]({ ...grant, level: "trusted" })
      expect(yield* owner["bots.grants"]({ botId: w.bot.id })).toMatchObject([
        { subjectId: w.dan.id, level: "trusted" },
      ])
      yield* owner["bots.removeGrant"]({ botId: w.bot.id, subjectKind: "person", subjectId: w.dan.id })
      expect(yield* owner["bots.grants"]({ botId: w.bot.id })).toEqual([])
      // bots.update takes the new fields from the owner alone.
      const change = {
        botId: w.bot.id,
        displayName: "Pony",
        replyIn: "mention",
        runtimeMode: "auto",
        model: null,
      } as const
      expect(yield* tag(ben["bots.update"]({ ...change, paused: true }))).toBe("Forbidden")
      expect(
        yield* owner["bots.update"]({
          ...change,
          paused: true,
          useAccess: "granted",
          chatAccess: "everyone",
          guestAccess: "contacts",
        }),
      ).toMatchObject({ paused: true, useAccess: "granted", chatAccess: "everyone", guestAccess: "contacts" })
    }),
  )

  it.effect("Activity lists other people's turns only, newest first, in pages", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      const owner = yield* as(w.owner.id)
      yield* ask(w, w.owner, "mine")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      yield* w.fake.emit(w.bot.id, done("ok"))
      yield* waitFor(turnStates(w.bot.id), (s) => s.at(-1) === "completed")
      for (const n of [1, 2]) {
        yield* TestClock.adjust("1 minutes")
        yield* ask(w, w.ben, `ben ${n}`)
        yield* until(
          () => w.fake.starts().length,
          (k) => k === n + 1,
        )
        yield* w.fake.emit(w.bot.id, done("ok"))
        yield* waitFor(turnStates(w.bot.id), (s) => s.at(-1) === "completed" && s.length === n + 1)
      }
      const page = yield* owner["bots.activity"]({ botId: w.bot.id, before: null, limit: 1 })
      expect(page).toHaveLength(1)
      expect(page[0]).toMatchObject({
        personId: w.ben.id,
        personName: "ben",
        where: "#general · Team",
        state: "completed",
        ranOn: "owner",
      })
      expect(page[0]!.t3ThreadId).not.toBeNull()
      const next = yield* owner["bots.activity"]({ botId: w.bot.id, before: page[0]!.startedAt, limit: 10 })
      expect(next).toHaveLength(1)
      expect(next[0]!.startedAt).toBeLessThan(page[0]!.startedAt)
    }),
  )
})
