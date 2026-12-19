import { assert, describe, it } from "@effect/vitest"
import { BOT_TEMPLATES, type BotActivityItem, type BotRequest } from "@nawah/contracts"
import { Effect } from "effect"
import {
  answerRequest,
  botActivityOf,
  botGrantsOf,
  botStateFor,
  loadActivity,
  loadGrants,
  loadMoreActivity,
  loadRequests,
  loadRunner,
  myRunnerOf,
  openBotRequests,
  recipeCapableConnectors,
  removeGrant,
  removeRunner,
  setGrant,
  setRunner,
} from "./botAccess.ts"
import { applyLive } from "./live.ts"
import { layerFake } from "./fake/backend.ts"
import { FakeDb } from "./fake/db.ts"
import { NawahClient } from "./NawahClient.ts"
import { emptyStore } from "./store.ts"

const T0 = 1_760_000_000_000
const world = () => {
  const db = new FakeDb(() => T0)
  return { db, layer: layerFake(db) }
}
const botOf = (db: FakeDb) => [...db.bots.values()].find((b) => b.ownerId === db.meId)!

const request = (db: FakeDb, over: Partial<BotRequest> = {}): BotRequest => {
  const r: BotRequest = {
    id: `br_${db.requests.length + 1}` as BotRequest["id"],
    botId: botOf(db).id,
    personId: "p_hussein" as BotRequest["personId"],
    personName: "Hussein",
    conversationId: "c_x" as BotRequest["conversationId"],
    triggerMessageId: "m_x" as BotRequest["triggerMessageId"],
    state: "open",
    createdAt: T0,
    decidedAt: null,
    ...over,
  }
  db.requests.push(r)
  return r
}

describe("Bot access in the client", () => {
  it.effect("a Bot has today's access until its owner changes it", () => {
    const { db, layer } = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const bot = botOf(db)
      assert.deepStrictEqual(
        { u: bot.useAccess, c: bot.chatAccess, p: bot.paused, g: bot.guestAccess },
        { u: "members", c: "owner", p: false, g: "off" },
      )
      const next = yield* call("bots.update", {
        botId: bot.id,
        displayName: bot.displayName,
        replyIn: bot.replyIn,
        runtimeMode: bot.runtimeMode,
        model: bot.model,
        paused: true,
        useAccess: "granted",
        chatAccess: "everyone",
        guestAccess: "contacts",
      })
      assert.deepStrictEqual(
        { u: next.useAccess, c: next.chatAccess, p: next.paused, g: next.guestAccess },
        { u: "granted", c: "everyone", p: true, g: "contacts" },
      )
    }).pipe(Effect.provide(layer))
  })

  it.effect("grants: set, change, list and remove for a person and a Group", () => {
    const { db, layer } = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const bot = botOf(db)
      let store = emptyStore
      const apply = <E>(update: Effect.Effect<(s: typeof store) => typeof store, E>) =>
        Effect.map(update, (u) => {
          store = u(store)
        })
      yield* apply(setGrant(call, bot.id, "person", "p_hussein", "user"))
      yield* apply(setGrant(call, bot.id, "person", "p_hussein", "trusted"))
      yield* apply(setGrant(call, bot.id, "group", "g_team", "user"))
      assert.deepStrictEqual(
        botGrantsOf(store, bot.id).map((g) => [g.subjectKind, g.level, g.subjectName]),
        [
          ["person", "trusted", "Hussein Al-Hakim"],
          ["group", "user", "Nawah Team"],
        ],
      )
      yield* apply(loadGrants(call, bot.id))
      assert.strictEqual(botGrantsOf(store, bot.id).length, 2)
      yield* apply(removeGrant(call, bot.id, "person", "p_hussein"))
      assert.deepStrictEqual(
        botGrantsOf(store, bot.id).map((g) => g.subjectId),
        ["g_team"],
      )
      const refused = yield* Effect.flip(setGrant(call, bot.id, "person", "p_nobody", "user"))
      assert.strictEqual(refused._tag, "NotFound")
      const owner = yield* Effect.flip(setGrant(call, bot.id, "person", db.meId, "user"))
      assert.strictEqual(owner._tag, "Invalid")
    }).pipe(Effect.provide(layer))
  })

  it.effect("requests: answered once; always adds a grant; a second answer is a Conflict; old ones expire", () => {
    const { db, layer } = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const first = request(db)
      const second = request(db, { personId: "p_omar" as BotRequest["personId"], createdAt: T0 + 1 })
      const stale = request(db, { createdAt: T0 - 25 * 3_600_000 })
      let store = emptyStore
      store = (yield* loadRequests(call))(store)
      assert.deepStrictEqual(
        openBotRequests(store).map((r) => r.id),
        [second.id, first.id],
      )
      assert.strictEqual(db.requests.find((r) => r.id === stale.id)!.state, "expired")

      store = (yield* answerRequest(call, first.id, "once"))(store)
      assert.deepStrictEqual(
        openBotRequests(store).map((r) => r.id),
        [second.id],
      )
      assert.strictEqual((yield* Effect.flip(answerRequest(call, first.id, "decline")))._tag, "Conflict")
      yield* answerRequest(call, second.id, "always")
      assert.deepStrictEqual(
        db.grants.map((g) => [g.subjectId, g.level]),
        [["p_omar", "user"]],
      )
      assert.strictEqual((yield* Effect.flip(answerRequest(call, stale.id, "once")))._tag, "Conflict")
    }).pipe(Effect.provide(layer))
  })

  it.effect("activity loads newest first and pages by startedAt", () => {
    const { db, layer } = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const bot = botOf(db)
      const turn = (n: number): BotActivityItem => ({
        turnId: `t_${n}` as BotActivityItem["turnId"],
        botId: bot.id,
        personId: "p_hussein" as BotActivityItem["personId"],
        personName: "Hussein",
        where: "a Chat",
        state: "completed",
        ranOn: "owner",
        t3ThreadId: null,
        startedAt: T0 + n,
        endedAt: T0 + n + 1,
      })
      for (let n = 1; n <= 35; n++) db.activity.push(turn(n))
      let store = (yield* loadActivity(call, bot.id))(emptyStore)
      assert.strictEqual(botActivityOf(store, bot.id).length, 30)
      assert.strictEqual(botActivityOf(store, bot.id)[0]!.turnId, "t_35")
      const last = botActivityOf(store, bot.id).at(-1)!
      store = (yield* loadMoreActivity(call, bot.id, last.startedAt))(store)
      assert.strictEqual(botActivityOf(store, bot.id).length, 35)
      assert.strictEqual(botActivityOf(store, bot.id).at(-1)!.turnId, "t_1")
    }).pipe(Effect.provide(layer))
  })

  it.effect("a runner: someone else's Bot that runs elsewhere, on a computer that can run recipes", () => {
    const { db, layer } = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const mine = botOf(db)
      // A Bot made by someone else (the fake is a one-person world, so it is put there).
      const theirs = {
        ...mine,
        id: "b_theirs" as typeof mine.id,
        ownerId: "p_hussein" as typeof mine.ownerId,
        runsOn: "user-then-owner" as const,
      }
      db.bots.set(theirs.id, theirs)
      const laptop = db.connectors[0]!
      let store = emptyStore
      const input = {
        botId: theirs.id,
        connectorId: laptop.id,
        projectId: null,
        model: null,
        runtimeMode: "approval-required",
      } as const

      assert.deepStrictEqual(
        recipeCapableConnectors({ ...store, connectors: db.connectors }).map((c) => c.id),
        [laptop.id],
      )
      assert.strictEqual((yield* Effect.flip(setRunner(call, { ...input, botId: mine.id })))._tag, "Invalid") // my own
      db.bots.set(theirs.id, { ...theirs, runsOn: "owner" })
      assert.strictEqual((yield* Effect.flip(setRunner(call, input)))._tag, "Invalid") // runs only for its owner
      db.bots.set(theirs.id, theirs)
      assert.strictEqual(
        (yield* Effect.flip(setRunner(call, { ...input, projectId: "t3p_nope" as never })))._tag,
        "Invalid",
      )
      Object.assign(laptop, { capabilities: [] })
      const old = yield* Effect.flip(setRunner(call, input))
      assert.deepStrictEqual(
        [old._tag, "message" in old ? old.message : ""],
        ["Invalid", "Update nawah-connector on this computer"],
      )
      Object.assign(laptop, { capabilities: ["bot-recipes"] })

      store = (yield* loadRunner(call, theirs.id))(store)
      assert.strictEqual(myRunnerOf(store, theirs.id), null)
      store = (yield* setRunner(call, { ...input, projectId: "t3p_nawah" as never }))(store)
      assert.deepStrictEqual(
        [myRunnerOf(store, theirs.id)?.t3ProjectName, myRunnerOf(store, theirs.id)?.online],
        ["nawah", true],
      )
      // The avatar shows my computer's state, not the owner's.
      store = { ...store, botStatus: { [theirs.id]: { botId: theirs.id, state: "working", detail: null } } }
      assert.strictEqual(botStateFor(store, theirs.id)?.state, "idle")
      store = applyLive(
        store,
        { _tag: "RunnerStatusChanged", status: { botId: theirs.id, state: "needs-you", detail: "1 waiting" } },
        { openConversationId: null },
      )
      assert.strictEqual(botStateFor(store, theirs.id)?.state, "needs-you")
      store = (yield* removeRunner(call, theirs.id))(store)
      assert.strictEqual(myRunnerOf(store, theirs.id), null)
      assert.strictEqual(botStateFor(store, theirs.id)?.state, "working")
    }).pipe(Effect.provide(layer))
  })

  it.effect("a recipe: create from a template's values, and the version rises with an edit", () => {
    const { db, layer } = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const reviewer = BOT_TEMPLATES.find((t) => t.id === "reviewer")!
      const laptop = db.connectors[0]!
      const made = yield* call("bots.create", {
        connectorId: laptop.id,
        t3ProjectId: "t3p_nawah" as never,
        handle: "rev",
        displayName: "Rev",
        replyIn: "mention",
        chatMode: reviewer.chatMode,
        soul: reviewer.soul,
        instructions: reviewer.instructions,
        runsOn: "user-then-owner",
        runtimeMode: reviewer.runtimeMode,
        model: null,
      })
      assert.deepStrictEqual(
        [made.recipeVersion, made.runsOn, made.soul === reviewer.soul],
        [1, "user-then-owner", true],
      )
      const edit = {
        botId: made.id,
        displayName: "Rev",
        replyIn: "mention",
        runtimeMode: made.runtimeMode,
        model: null,
      } as const
      assert.strictEqual((yield* call("bots.update", { ...edit, soul: made.soul })).recipeVersion, 1)
      assert.strictEqual((yield* call("bots.update", { ...edit, instructions: "New" })).recipeVersion, 2)
    }).pipe(Effect.provide(layer))
  })
})
