import { assert, describe, it } from "@effect/vitest"
import {
  DEFAULT_GATES,
  DEFAULT_LEVEL_CAPS,
  OPEN_RULES,
  type Bot,
  type BotGroupPlace,
  type RuntimeMode,
  type T3Model,
} from "@nawah/contracts"
import { Effect } from "effect"
import {
  approvalChoices,
  approvalSetting,
  botHome,
  customIn,
  gatePatch,
  isHome,
  loadPlaces,
  modesHere,
  modeThatRuns,
  moveBot,
  offeredModes,
  onlyChoice,
  opensToMembers,
  opensToOthers,
  placesOf,
  rulesEndedBy,
  setPlace,
  updateBot,
} from "./botModel.ts"
import { layerFake } from "./fake/backend.ts"
import { FakeDb } from "./fake/db.ts"
import { applyLive } from "./live.ts"
import { type Call, type ClientFailure, NawahClient, Offline, ServerOutdated } from "./NawahClient.ts"
import { emptyStore, type Store } from "./store.ts"

const ATLAS = "b_atlas" as Bot["id"]
const TEAM = "g_team" as never
const world = () => {
  const db = new FakeDb(() => 1_760_000_000_000)
  const bot = db.bots.get(ATLAS)!
  const entry = { bot, status: db.botStatus.get(ATLAS)! }
  const store: Store = {
    ...emptyStore,
    bots: [entry],
    connectors: db.connectors,
    conversations: { c_1: { members: { people: [], bots: [entry], guests: [entry], former: [] } } as never },
  }
  return { db, bot, store, layer: layerFake(db) }
}
const context = { openConversationId: null }

describe("Bot model in the client", () => {
  it.effect("another device's change replaces every copy, so a later patch can't put an old value back", () => {
    const w = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      let store = w.store
      w.db.listen((e) => (store = applyLive(store, e, context)))
      yield* updateBot(call, w.bot, { runtimeMode: "approval-required" })
      const copies = (s: Store) => [
        s.bots[0]!.bot,
        s.conversations["c_1"]!.members.bots[0]!.bot,
        s.conversations["c_1"]!.members.guests[0]!.bot,
      ]
      assert.deepStrictEqual(
        copies(store).map((b) => b.runtimeMode),
        ["approval-required", "approval-required", "approval-required"],
      )
      const saved = (yield* updateBot(call, w.bot, { displayName: "Atlas 2" }))(store)
      assert.deepStrictEqual(
        copies(saved).map((b) => [b.displayName, b.runtimeMode]),
        copies(saved).map(() => ["Atlas 2", "approval-required"]),
      )
    }).pipe(Effect.provide(w.layer))
  })

  it.effect("an older server that needs whole updates gets them; no other failure is tried again", () => {
    const { bot, store } = world()
    const sent: Array<unknown> = []
    const server = (fail: ClientFailure | null) =>
      ((_tag: string, payload: object) => {
        sent.push(payload)
        return fail && !("replyIn" in payload) ? Effect.fail(fail) : Effect.succeed({ ...bot, ...payload })
      }) as unknown as Call
    const patch = { displayName: "Atlas 2" }
    const { id: botId, replyIn, runtimeMode, model } = bot
    const old = (payload: string | null) => new ServerOutdated({ message: "Update your server", payload })
    return Effect.gen(function* () {
      const next = (yield* updateBot(server(old('Missing key\n  at ["replyIn"]')), bot, patch))(store)
      assert.strictEqual(next.bots[0]!.bot.displayName, "Atlas 2")
      assert.deepStrictEqual(sent.splice(0), [
        { botId, ...patch },
        { botId, replyIn, runtimeMode, model, ...patch },
      ])
      for (const other of [old(null), old('Missing key\n  at ["other"]'), new Offline({ message: "gone" })]) {
        assert.strictEqual(yield* Effect.flip(updateBot(server(other), bot, patch)), other)
        assert.deepStrictEqual(sent.splice(0), [{ botId, ...patch }])
      }
      yield* updateBot(server(null), bot, patch)
      assert.deepStrictEqual(sent, [{ botId, ...patch }])
    })
  })

  it("an event without a Bot (an older server) changes only the status; an old runner event nothing", () => {
    const { store, bot } = world()
    const status = { botId: ATLAS, state: "working", detail: null } as const
    const next = applyLive(store, { _tag: "BotStatusChanged", status }, context)
    assert.strictEqual(next.bots[0]!.bot, bot)
    assert.strictEqual(next.botStatus[ATLAS]?.state, "working")
    assert.strictEqual(applyLive(store, { _tag: "RunnerStatusChanged", status }, context), store)
  })

  it("a Bot I made on another device joins my list, someone else's doesn't", () => {
    const { db, store, bot } = world()
    const mine = { ...store, me: db.personWithStatus(db.meId) }
    const made = (ownerId: string) =>
      applyLive(
        mine,
        {
          _tag: "BotStatusChanged",
          status: { botId: "b_new" as never, state: "idle", detail: null },
          bot: { ...bot, id: "b_new" as never, ownerId: ownerId as never },
        },
        context,
      ).bots.length
    assert.deepStrictEqual([made(db.meId), made("p_hussein")], [2, 1])
  })

  it.effect("a move to the Bot's own folder", () => {
    const w = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const laptop = w.db.connectors[0]!
      assert.deepStrictEqual(botHome(w.store, w.bot), { computer: laptop.name, project: "nawah" })
      const rule = { botId: ATLAS, tool: "command", createdBy: "p_ali", createdAt: 1 }
      w.db.rules.push(
        { ...rule, id: "x_1", pattern: "git status", match: "prefix" } as never,
        { ...rule, id: "x_2", pattern: "make it", match: "exact" } as never,
      )
      const moved = yield* moveBot(call, ATLAS, laptop.id, null)
      assert.strictEqual(moved.removedRules, 1)
      const store = moved.update({ ...w.store, rules: { [ATLAS]: [...w.db.rules] } })
      assert.isUndefined(store.rules[ATLAS])
      assert.deepStrictEqual(botHome(store, store.bots[0]!.bot), { computer: laptop.name, project: null })
      const theirs = { ...w.bot, connectorId: "k_theirs" as never, computerName: null }
      assert.strictEqual(botHome(store, theirs).computer, null)
    }).pipe(Effect.provide(w.layer))
  })

  it.effect("settings per Group: loaded, patched one key at a time", () => {
    const w = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      let store = (yield* loadPlaces(call, ATLAS))(w.store)
      const [before] = placesOf(store, ATLAS)!
      assert.isTrue(opensToMembers(before!, "auto"))
      assert.isFalse(opensToMembers(before!, "approval-required"))
      assert.isFalse(opensToMembers({ ...before!, memberMode: "auto" }, "full-access"))
      store = (yield* setPlace(call, ATLAS, TEAM, { memberMode: "auto" }))(store)
      store = (yield* setPlace(call, ATLAS, TEAM, { limitMode: "auto" }))(store)
      assert.deepStrictEqual(placesOf(store, ATLAS), [{ ...before!, memberMode: "auto", limitMode: "auto" }])
    }).pipe(Effect.provide(w.layer))
  })

  it("offers only what the provider supports, and fills in a choice only when there is one", () => {
    const model = { runtimeModes: ["approval-required", "full-access"] } as unknown as T3Model
    assert.deepStrictEqual(offeredModes(emptyStore, model), ["approval-required", "full-access"])
    assert.strictEqual(offeredModes(emptyStore, undefined).length, 4)
    assert.deepStrictEqual(
      [
        modeThatRuns(emptyStore, "auto", model),
        modeThatRuns(emptyStore, "auto", model, "others"),
        modeThatRuns(emptyStore, "full-access", model, "others"),
        modeThatRuns(emptyStore, "full-access", model, "owner", "auto"),
        modeThatRuns(emptyStore, "auto", undefined, "others"),
      ],
      ["full-access", "approval-required", "full-access", "approval-required", "auto"],
    )
    const capped = { server: { ...emptyStore.server, rules: { ...OPEN_RULES, botMaxAccess: "auto" } } } as const
    assert.deepStrictEqual(offeredModes(capped, model), ["approval-required"])
    assert.deepStrictEqual(
      [
        modeThatRuns(capped, "full-access", undefined),
        modeThatRuns(capped, "full-access", model),
        modeThatRuns(capped, "auto", model),
        modeThatRuns(capped, "auto-accept-edits", undefined, "owner", "auto"),
      ],
      ["auto", "approval-required", "approval-required", "auto-accept-edits"],
    )
    assert.deepStrictEqual([onlyChoice([1]), onlyChoice([1, 2]), onlyChoice([])], [1, null, null])
  })

  it("a gate set by hand keeps what the screen showed for the other one", () => {
    const bot = { ...world().bot, runtimeMode: "full-access", gates: DEFAULT_GATES, gatesFollowMode: true } as const
    assert.deepStrictEqual(gatePatch(bot, "spend", "always"), {
      gates: { ...DEFAULT_GATES, promise: "never", spend: "always" },
      gatesFollowMode: false,
    })
    assert.deepStrictEqual(gatePatch(bot, "proactivePost", "always"), {
      gates: { ...DEFAULT_GATES, proactivePost: "always" },
      gatesFollowMode: true,
    })
  })

  const place = (patch: object = {}) =>
    ({
      botId: ATLAS,
      groupId: TEAM,
      groupName: "Team",
      mode: null,
      memberMode: null,
      limitMode: null,
      replyIn: null,
      useAccess: null,
      instructions: "",
      ...patch,
    }) as BotGroupPlace

  it("a move ends every Always-allow rule on another computer, only the prefix ones in another project", () => {
    const { bot } = world()
    const rules = [{ match: "exact" }, { match: "prefix" }, { match: "exact" }] as never
    const here = { connectorId: bot.connectorId, t3ProjectId: bot.t3ProjectId }
    assert.isTrue(isHome(bot, here))
    assert.strictEqual(rulesEndedBy(bot, rules, here), 0)
    assert.strictEqual(rulesEndedBy(bot, rules, { ...here, t3ProjectId: null }), 1)
    assert.strictEqual(rulesEndedBy(bot, rules, { ...here, connectorId: "k_other" }), 3)
    // In its own folder the wire has "" for the project.
    const own = { ...bot, ownFolder: true, t3ProjectId: "" as never }
    assert.isTrue(isHome(own, { ...here, t3ProjectId: null }))
  })

  it("the modes a Group's turns really run in", () => {
    const { bot: atlas, store } = world()
    const bot = { ...atlas, runtimeMode: "full-access" as const }
    assert.deepStrictEqual(modesHere(store, bot, null), { mine: "full-access", others: "approval-required" })
    assert.strictEqual(modesHere(store, bot, place({ memberMode: "auto" })).others, "auto")
    const limited = place({ memberMode: "full-access", limitMode: "approval-required" })
    assert.deepStrictEqual(modesHere(store, bot, limited), { mine: "approval-required", others: "approval-required" })
    // Members never get more than the owner.
    const asks = { ...bot, runtimeMode: "approval-required" as const }
    assert.strictEqual(modesHere(store, asks, place({ memberMode: "full-access" })).others, "approval-required")
  })

  it("what is custom in a Group: never the admins' limit, nor blank instructions", () => {
    assert.deepStrictEqual(customIn(place({ limitMode: "auto", instructions: "  " })), [])
    assert.deepStrictEqual(
      customIn(place({ memberMode: "auto", useAccess: "owner", replyIn: "mention", instructions: "Hi" })),
      ["permissions", "access", "replies", "instructions"],
    )
  })

  it("an approval offers only answers that hold, and leads to the setting that made it ask", () => {
    const all = ["allow-once", "always-allow", "always-allow-similar", "deny"] as const
    assert.deepStrictEqual(approvalChoices({ reason: "mode", similar: "git status" }), all)
    assert.deepStrictEqual(approvalChoices({ reason: null, similar: null }), ["allow-once", "always-allow", "deny"])
    for (const reason of ["gate", "outside", "group-limit", "server-limit"] as const)
      assert.deepStrictEqual(approvalChoices({ reason, similar: "git status" }), ["allow-once", "deny"])

    assert.deepStrictEqual(approvalSetting("member-mode", TEAM), { tab: "groups", groupId: TEAM })
    assert.deepStrictEqual(approvalSetting("member-mode", null), { tab: "people" })
    assert.deepStrictEqual(approvalSetting("mode", null), { tab: "permissions" })
    assert.deepStrictEqual(approvalSetting("gate", TEAM), { tab: "permissions" })
    for (const reason of ["server-limit", "question", "provider", null] as const)
      assert.isNull(approvalSetting(reason, TEAM))
  })

  describe("what lets others go without asking, and where", () => {
    const ask = "approval-required"
    const caps = (user: RuntimeMode | null) => ({
      levelCaps: { ...DEFAULT_LEVEL_CAPS, user: { ...DEFAULT_LEVEL_CAPS.user, runtimeMode: user } },
    })
    const CODEX = { instanceId: "codex", model: "gpt-sol" }
    type Case = readonly [string, Partial<Bot>, object, Parameters<typeof opensToOthers>[2], ReadonlyArray<string>]
    const here = (patch: object) => ({ place: { groupId: TEAM, patch } })
    const cases: ReadonlyArray<Case> = [
      ["others: Same as when I ask", { runtimeMode: "auto" }, {}, { bot: caps(null) }, ["*:auto", "Team:auto"]],
      ["others: Same as when I ask, and I ask too", { runtimeMode: ask }, {}, { bot: caps(null) }, []],
      ["others: a mode", {}, {}, { bot: caps("auto-accept-edits") }, ["*:auto-accept-edits", "Team:auto-accept-edits"]],
      ["others: not where the Group has its own", {}, { memberMode: ask }, { bot: caps("auto") }, ["*:auto"]],
      ["others: lowered", caps("auto"), {}, { bot: caps(ask) }, []],
      ["others: up again from what was allowed", caps("auto-accept-edits"), {}, { bot: caps("auto") }, []],
      [
        "mine, theirs is mine",
        { runtimeMode: ask, ...caps(null) },
        {},
        { bot: { runtimeMode: "auto" } },
        ["*:auto", "Team:auto"],
      ],
      ["mine, theirs is Ask", { runtimeMode: ask }, {}, { bot: { runtimeMode: "full-access" } }, []],
      [
        "mine, held a Group's members back",
        { runtimeMode: ask },
        { memberMode: "auto" },
        { bot: { runtimeMode: "auto" } },
        ["Team:auto"],
      ],
      ["a Group: members", {}, {}, here({ memberMode: "auto" }), ["Team:auto"]],
      [
        "a Group: members, held by mine until I raise it",
        { runtimeMode: ask },
        {},
        here({ memberMode: "auto" }),
        ["Team:auto"],
      ],
      [
        "a Group: members, held by a limit until it is lifted",
        {},
        { limitMode: ask },
        here({ memberMode: "auto" }),
        ["Team:auto"],
      ],
      [
        "a Group: mine lets members go",
        { runtimeMode: ask },
        { memberMode: "auto" },
        here({ mode: "full-access" }),
        ["Team:auto"],
      ],
      [
        "a Group: back to the Bot's, which is open",
        caps("auto"),
        { memberMode: ask },
        here({ memberMode: null }),
        ["Team:auto"],
      ],
      ["a Group: higher than already allowed", {}, { memberMode: "auto" }, here({ memberMode: "full-access" }), []],
      ["a Group: something else", {}, {}, here({ replyIn: "mention" }), []],
      [
        "a model whose provider has Auto",
        { model: CODEX as never, ...caps("auto") },
        {},
        { bot: { model: null } },
        ["*:auto", "Team:auto"],
      ],
      ["a Bot of one Group has only that place", { kind: "group" }, {}, { bot: caps("auto") }, ["Team:auto"]],
      ["a Bot only for me has no others", { kind: "me" }, {}, { bot: caps("auto") }, []],
    ]
    for (const [name, has, group, change, expected] of cases)
      it(name, () => {
        const { db, bot: atlas, store } = world()
        const bot = { ...atlas, runtimeMode: "full-access" as const, ...has }
        const models = { [bot.connectorId]: db.models(bot.connectorId) }
        const s = { ...store, models, botPlaces: { [ATLAS]: [place(group)] } }
        assert.deepStrictEqual(
          opensToOthers(s, bot, change).map((o) => `${o.group ?? "*"}:${o.mode}`),
          expected,
        )
      })
  })
})
