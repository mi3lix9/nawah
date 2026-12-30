import { it } from "@effect/vitest"
import {
  CAPABILITY_MODE_CAP,
  DEFAULT_LEVEL_CAPS,
  GROUP_EVENT_REF,
  type BotId,
  type TurnEvent,
  type TurnId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { as, botWorld, everything, setCapabilities, turnStates, until, waitFor } from "../../test/bots.ts"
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
      // Anyone's Auto but the owner's needs a connector that never turns it into Full access.
      yield* setCapabilities(w.connectorId, [CAPABILITY_MODE_CAP])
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
      // while use is owner-only, so Always also widens it to "granted" (only me and people I pick).
      yield* ask(w, w.ben, "fourth")
      yield* settle(w.bot.id)
      const [third] = yield* owner["bots.requests"]()
      yield* owner["bots.answerRequest"]({ requestId: third!.id, answer: "always" })
      expect((yield* db<{ useAccess: string }>`SELECT use_access FROM bots WHERE id = ${w.bot.id}`)[0]!.useAccess).toBe(
        "granted",
      )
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
      const busy = (yield* everything(w.ben, w.cid)).find((m) => m.kind === "system" && m.ref !== GROUP_EVENT_REF)!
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
      const notice = (yield* everything(w.ben, w.cid)).find((m) => m.kind === "system" && m.ref !== GROUP_EVENT_REF)!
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

  it.effect("bots.grants, bots.requests and approvals.pending page by cursor, and work without one", () =>
    Effect.gen(function* () {
      const w = yield* roomWorld()
      const db = yield* sql
      const owner = yield* as(w.owner.id)

      // 120 grants: 100 in the first page, the rest after the last row's cursor.
      yield* db`
        WITH a AS (INSERT INTO accounts (id, kind, handle, display_name)
          SELECT 'p_g' || lpad(i::text, 4, '0'), 'person', 'granted_' || i, 'Granted' FROM generate_series(1, 120) AS i)
        INSERT INTO people (id, email, password_hash, created_at)
        SELECT 'p_g' || lpad(i::text, 4, '0'), i || '@granted.test', 'x', 1 FROM generate_series(1, 120) AS i`
      yield* db`INSERT INTO bot_grants (bot_id, subject_kind, subject_id, level, "by", created_at)
        SELECT ${w.bot.id}, 'person', 'p_g' || lpad(i::text, 4, '0'), 'user', ${w.owner.id}, i FROM generate_series(1, 120) AS i`
      const first = yield* owner["bots.grants"]({ botId: w.bot.id })
      expect(first).toHaveLength(100)
      const last = first.at(-1)!
      const rest = yield* owner["bots.grants"]({
        botId: w.bot.id,
        afterCreatedAt: last.createdAt,
        afterSubjectId: last.subjectId,
      })
      expect(rest.map((g) => g.subjectId)).toEqual(
        Array.from({ length: 20 }, (_, i) => `p_g${String(101 + i).padStart(4, "0")}`),
      )

      // Requests: three open ones, newest first; `before` skips what the last page showed.
      const people = [w.ben, w.dan, yield* person("eve")]
      for (const [i, p] of people.entries())
        yield* db`INSERT INTO bot_requests (id, bot_id, person_id, conversation_id, trigger_message_id, state, created_at)
                  VALUES (${`br_${i}`}, ${w.bot.id}, ${p.id}, ${w.cid}, 'm_x', 'open', ${Date.now() + i})`
      const all = yield* owner["bots.requests"]({})
      expect(all.map((r) => r.id)).toEqual(["br_2", "br_1", "br_0"])
      expect((yield* owner["bots.requests"]({ before: all[1]!.createdAt })).map((r) => r.id)).toEqual(["br_0"])
      expect(yield* owner["bots.requests"]({ before: null })).toHaveLength(3)

      // Approvals: the same cursor.
      const [turn] = yield* db<{ id: string }>`
        INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, state, started_at, connector_id)
        VALUES ('t_p', ${w.bot.id}, ${w.cid}, 'm_x', 'running', 1, ${w.connectorId}) RETURNING id`
      for (let i = 0; i < 3; i++)
        yield* db`INSERT INTO approvals (id, bot_id, turn_id, conversation_id, t3_request_id, tool, summary, state, created_at)
                  VALUES (${`a_${i}`}, ${w.bot.id}, ${turn!.id}, ${w.cid}, ${`r${i}`}, 'bash', 's', 'pending', ${100 + i})`
      const pending = yield* owner["approvals.pending"]({})
      expect(pending.map((a) => a.id)).toEqual(["a_2", "a_1", "a_0"])
      expect((yield* owner["approvals.pending"]({ before: pending[1]!.createdAt })).map((a) => a.id)).toEqual(["a_0"])
    }),
  )
})
