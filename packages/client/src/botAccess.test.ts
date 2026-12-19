import { assert, describe, it } from "@effect/vitest"
import { BOT_TEMPLATES, type BotActivityItem, type BotRequest } from "@nawah/contracts"
import { Effect } from "effect"
import {
  activityMinutes,
  approvalDecider,
  activityState,
  answerRequest,
  mayOpenBotChat,
  mayRunOnMyComputer,
  requestNoticeState,
  withActivity,
  withAnswered,
  withGrant,
  withoutGrant,
  withRunner,
  botActivityOf,
  botGrantsOf,
  botStateFor,
  loadActivity,
  loadGrants,
  loadMoreActivity,
  loadMoreGrants,
  loadMoreRequests,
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
import { unknownApprovals } from "./select.ts"
import { layerFake } from "./fake/backend.ts"
import { FakeDb } from "./fake/db.ts"
import { NawahClient } from "./NawahClient.ts"
import { emptyStore } from "./store.ts"

const T0 = 1_760_000_000_000
/** The fake world without its seeded request, grant and Activity, so each test counts only its own. */
const world = () => {
  const db = new FakeDb(() => T0)
  db.requests.length = 0
  db.grants.length = 0
  db.activity.length = 0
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

  it("later pages of grants and requests merge into what is loaded, without repeats", () =>
    Effect.gen(function* () {
      const calls: Array<{ name: string; payload: unknown }> = []
      const grant = (id: string, createdAt: number) =>
        ({
          botId: "b_1",
          subjectKind: "person",
          subjectId: id,
          subjectName: id,
          level: "user",
          by: "p_me",
          createdAt,
        }) as unknown as Parameters<typeof withGrant>[1]
      const request = (id: string, createdAt: number) => ({ id, createdAt, state: "open" }) as unknown as BotRequest
      const call = ((name: string, payload: unknown) => {
        calls.push({ name, payload })
        return Effect.succeed(
          name === "bots.grants" ? [grant("p_1", 1), grant("p_2", 2)] : [request("br_1", 5), request("br_2", 4)],
        )
      }) as never
      let s = withGrant(emptyStore, grant("p_1", 1))
      s = (yield* loadMoreGrants(call, "b_1" as never, { createdAt: 1, subjectId: "p_1" }))(s)
      assert.deepStrictEqual(
        botGrantsOf(s, "b_1").map((g) => g.subjectId),
        ["p_1", "p_2"],
      )
      assert.deepStrictEqual(calls[0], {
        name: "bots.grants",
        payload: { botId: "b_1", afterCreatedAt: 1, afterSubjectId: "p_1" },
      })
      s = { ...s, botRequests: [request("br_1", 5)] }
      s = (yield* loadMoreRequests(call, 5))(s)
      assert.deepStrictEqual(
        s.botRequests.map((r) => r.id),
        ["br_1", "br_2"],
      )
      assert.deepStrictEqual(calls[1], { name: "bots.requests", payload: { before: 5 } })
    }).pipe(Effect.runSync))

  it("the pure appliers keep what the server answered", () => {
    const grant = {
      botId: "b_1",
      subjectKind: "person",
      subjectId: "p_1",
      subjectName: "Omar",
      level: "user",
      by: "p_me",
      createdAt: T0,
    } as const as Parameters<typeof withGrant>[1]
    let s = withGrant(emptyStore, grant)
    s = withGrant(s, { ...grant, level: "trusted" })
    assert.deepStrictEqual(
      botGrantsOf(s, "b_1").map((g) => g.level),
      ["trusted"],
    )
    assert.strictEqual(botGrantsOf(withoutGrant(s, "b_1", "person", "p_1"), "b_1").length, 0)

    const item = (n: number): BotActivityItem => ({
      turnId: `t_${n}` as BotActivityItem["turnId"],
      botId: "b_1" as BotActivityItem["botId"],
      personId: "p_1" as BotActivityItem["personId"],
      personName: "Omar",
      where: "a Chat",
      state: "done",
      ranOn: "owner",
      t3ThreadId: null,
      startedAt: T0 - n * 1000,
      endedAt: T0 - n * 1000 + 90_000,
    })
    s = withActivity(s, "b_1", [item(1), item(2)], false)
    s = withActivity(s, "b_1", [item(2), item(3)], true)
    assert.deepStrictEqual(
      botActivityOf(s, "b_1").map((a) => a.turnId),
      ["t_1", "t_2", "t_3"],
    )
    assert.strictEqual(activityMinutes(item(1)), 2)
    assert.strictEqual(activityMinutes({ ...item(1), endedAt: null }), null)

    const open = { id: "br_1", state: "open", decidedAt: null } as unknown as BotRequest
    const withOpen = {
      ...s,
      botRequests: [open],
      inbox: [{ requestId: "br_1", readAt: null } as unknown as (typeof s.inbox)[number]],
    }
    const answered = withAnswered(withOpen, { ...open, state: "allowed", decidedAt: T0 })
    assert.strictEqual(answered.botRequests.length, 0)
    assert.strictEqual(answered.inbox[0]!.readAt, T0)

    const runner = { botId: "b_1" } as unknown as Parameters<typeof withRunner>[2] & object
    const ran = withRunner(
      { ...s, runnerStatus: { b_1: { botId: "b_1", state: "working", detail: null } } as never },
      "b_1",
      runner,
    )
    assert.strictEqual(myRunnerOf(ran, "b_1"), runner)
    const gone = withRunner(ran, "b_1", null)
    assert.strictEqual(myRunnerOf(gone, "b_1"), null)
    assert.strictEqual(gone.runnerStatus["b_1"], undefined)
  })

  it("a bot-request notice reads its state from the body the server keeps", () => {
    assert.strictEqual(requestNoticeState("Asked Ali to use @atlas"), "open")
    assert.strictEqual(requestNoticeState("Allowed"), "allowed")
    assert.strictEqual(requestNoticeState("Declined"), "declined")
    assert.strictEqual(requestNoticeState("Request expired"), "expired")
    assert.deepStrictEqual(
      ["done", "interrupted", "stopped", "awaiting-approval", "running", "queued"].map(activityState),
      ["done", "failed", "stopped", "waiting", "running", "running"],
    )
  })

  it("Run on my computer and Bot Chats follow the owner's choices", () => {
    const { db } = world()
    const mine = botOf(db)
    const theirs = [...db.bots.values()].find((b) => b.ownerId !== db.meId)!
    assert.isFalse(mayRunOnMyComputer({ ...mine, runsOn: "user" }, db.meId))
    assert.isTrue(mayRunOnMyComputer({ ...theirs, runsOn: "user" }, db.meId))
    assert.isFalse(mayRunOnMyComputer({ ...theirs, runsOn: "owner" }, db.meId))
    assert.isTrue(mayOpenBotChat(mine, db.meId))
    assert.isFalse(mayOpenBotChat({ ...theirs, chatAccess: "owner" }, db.meId))
    assert.isTrue(mayOpenBotChat({ ...theirs, chatAccess: "granted" }, db.meId))
  })

  it("approvals of a Bot I run on my computer load like my own Bots'", () => {
    const card = { id: "m_1", kind: "approval", ref: "a_1", authorId: "b_theirs" } as unknown as Parameters<
      typeof unknownApprovals
    >[1][number]
    assert.deepStrictEqual(unknownApprovals(emptyStore, [card]), [])
    const running = withRunner(emptyStore, "b_theirs", { botId: "b_theirs" } as never)
    assert.deepStrictEqual(unknownApprovals(running, [card]), ["a_1"])
  })

  it("approvalDecider: the server's decider, else the thread starter on a runner Bot, else the owner", () => {
    const bot = { bot: { id: "b_1", ownerId: "p_owner", runsOn: "user-then-owner" } }
    const store = {
      ...emptyStore,
      conversations: { c_1: { members: { bots: [bot] } } },
      messages: { c_1: [{ id: "m_root", authorId: "p_ben" }] },
    } as never
    const card = { authorId: "b_1", conversationId: "c_1", threadRootId: "m_root", deciderId: null } as never
    assert.strictEqual(approvalDecider(store, card, "p_owner"), "p_ben")
    assert.strictEqual(
      approvalDecider(store, { ...(card as object), deciderId: "p_owner" } as never, "p_owner"),
      "p_owner",
    )
    assert.strictEqual(
      approvalDecider(store, { ...(card as object), threadRootId: null } as never, "p_owner"),
      "p_owner",
    )
  })
})
