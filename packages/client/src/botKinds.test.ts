import { assert, describe, it } from "@effect/vitest"
import type { Bot, BotKind, GroupId } from "@nawah/contracts"
import { Effect } from "effect"
import { mayOpenBotChat } from "./botAccess.ts"
import {
  defaultAutomationTarget,
  groupBotsOf,
  homeGroupChoices,
  kindFields,
  kindHas,
  limitGroupBot,
  loadGroupBots,
  loadKindChanges,
  loadNotes,
  losesPlaces,
  mayJoin,
  notesOf,
  saveNotes,
  setBotKind,
} from "./botKinds.ts"
import { setPlace } from "./botModel.ts"
import { layerFake } from "./fake/backend.ts"
import { FakeDb } from "./fake/db.ts"
import { applyLive } from "./live.ts"
import { NawahClient, type Call } from "./NawahClient.ts"
import { emptyStore, type Store } from "./store.ts"

const ATLAS = "b_atlas" as Bot["id"]
const TEAM = "g_team" as GroupId

/** A store that follows the fake server, with the Team Group loaded. */
const run = (
  body: (w: {
    db: FakeDb
    call: Call
    store: () => Store
    apply: (u: (s: Store) => Store) => void
  }) => Effect.Effect<void, unknown>,
) => {
  const db = new FakeDb(() => 1_760_000_000_000)
  return Effect.gen(function* () {
    const { call } = yield* NawahClient
    let store: Store = {
      ...emptyStore,
      me: db.personWithStatus(db.meId),
      bots: [{ bot: db.bots.get(ATLAS)!, status: db.botStatus.get(ATLAS)! }],
      groups: { [TEAM]: yield* call("groups.get", { groupId: TEAM }) },
    }
    db.listen((e) => (store = applyLive(store, e, { openConversationId: null })))
    yield* body({ db, call, store: () => store, apply: (u) => (store = u(store)) })
  }).pipe(Effect.provide(layerFake(db)))
}
const fields = (kind: BotKind, home: GroupId | null = null) => kindFields(kind, home)!
const tag = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(self), (e) => (e as { _tag?: string })._tag)

describe("Bot kinds in the client", () => {
  it("the form: a Group Bot needs its Group, and each kind shows what it has room for", () => {
    assert.isNull(kindFields("group", null))
    assert.deepStrictEqual(kindFields("me", TEAM), { kind: "me", homeGroupId: null })
    assert.deepStrictEqual(kindFields("group", TEAM), { kind: "group", homeGroupId: TEAM })
    assert.deepStrictEqual(
      (["me", "group", "everywhere"] as const).map((k) => Object.values(kindHas(k))),
      [
        [true, false, false],
        [false, false, false],
        [true, true, true],
      ],
    )
  })

  it.effect("a switch: listed first, then made; the chat comes back with its messages", () =>
    run(({ call, store, apply, db }) =>
      Effect.gen(function* () {
        const chat = db.openBotChat(ATLAS).id
        const toTeam = yield* loadKindChanges(call, ATLAS, fields("group", TEAM))
        assert.isTrue(losesPlaces(toTeam) && toTeam.myBotChat)
        assert.isFalse(losesPlaces(yield* loadKindChanges(call, ATLAS, fields("everywhere"))))
        apply(yield* setBotKind(call, ATLAS, fields("group", TEAM)))
        const bot = store().bots[0]!.bot
        assert.deepStrictEqual([bot.kind, bot.homeGroupId], ["group", TEAM])
        assert.isFalse(mayOpenBotChat(bot, db.meId))
        assert.strictEqual(yield* tag(call("bots.openChat", { botId: ATLAS })), "Forbidden")
        assert.strictEqual(yield* tag(call("bots.update", { botId: ATLAS, guestAccess: "everyone" })), "Invalid")
        const target = defaultAutomationTarget(store(), bot)!
        assert.strictEqual(target._tag, "conversation")
        const list = yield* call("automations.list", { botId: ATLAS })
        assert.deepStrictEqual(
          list.filter((a) => a.enabled && a.target._tag === "bot-chat"),
          [],
        )

        apply(yield* setBotKind(call, ATLAS, fields("me")))
        assert.isFalse(store().groups[TEAM]!.members.some((m) => (m.memberId as string) === ATLAS))
        assert.strictEqual(yield* tag(call("groups.addBot", { groupId: TEAM, botId: ATLAS })), "Invalid")
        assert.strictEqual((yield* call("bots.openChat", { botId: ATLAS })).id, chat)
        assert.deepStrictEqual(defaultAutomationTarget(store(), store().bots[0]!.bot), { _tag: "bot-chat" })
      }),
    ),
  )

  it.effect("a new Bot for one Group joins it, and becomes mine alone when I leave", () =>
    run(({ call, store, db }) =>
      Effect.gen(function* () {
        assert.isTrue(homeGroupChoices(store()).some((g) => g.group.id === TEAM))
        const bot = yield* call("bots.create", {
          connectorId: db.connectors[0]!.id,
          t3ProjectId: null,
          handle: "team_bot",
          displayName: "Team Bot",
          replyIn: "mention",
          runtimeMode: "auto",
          model: null,
          ...fields("group", TEAM),
        })
        assert.isTrue(store().groups[TEAM]!.members.some((m) => (m.memberId as string) === bot.id))
        db.kinds.sendHome(TEAM, db.meId)
        assert.strictEqual(db.bots.get(bot.id)!.kind, "me")
        assert.isFalse(db.members.some((m) => m.memberId === (bot.id as string)))
      }),
    ),
  )

  it.effect("notes are kept per place", () =>
    run(({ call, store, apply }) =>
      Effect.gen(function* () {
        apply(yield* loadNotes(call, ATLAS, TEAM))
        assert.strictEqual(notesOf(store(), ATLAS, TEAM), "")
        assert.isUndefined(notesOf(store(), ATLAS))
        apply(yield* saveNotes(call, ATLAS, TEAM, "team"))
        apply(yield* saveNotes(call, ATLAS, null, "mine"))
        apply(yield* loadNotes(call, ATLAS, TEAM))
        assert.deepStrictEqual([notesOf(store(), ATLAS), notesOf(store(), ATLAS, TEAM)], ["mine", "team"])
      }),
    ),
  )

  it.effect("a Group's Bots, and the limit its admins set", () =>
    run(({ call, store, apply }) =>
      Effect.gen(function* () {
        assert.isUndefined(groupBotsOf(store(), TEAM))
        yield* setPlace(call, ATLAS, TEAM, { mode: "full-access", instructions: "ours", replyIn: "mention" })
        apply(yield* loadGroupBots(call, TEAM))
        const atlas = () => groupBotsOf(store(), TEAM)!.find((b) => b.botId === ATLAS)!
        assert.deepStrictEqual([atlas().modes.owner, atlas().limitMode], ["full-access", null])
        assert.notInclude(JSON.stringify(atlas()), "ours")
        apply(yield* limitGroupBot(call, atlas(), "approval-required"))
        assert.deepStrictEqual(atlas().modes, {
          owner: "approval-required",
          trusted: "approval-required",
          user: "approval-required",
        })
      }),
    ),
  )

  it("which Groups can be a Bot's home, and which Bots can be in a Group", () => {
    const group = (id: string, myPermissions: ReadonlyArray<string>, members: ReadonlyArray<string>) => [
      id,
      { group: { id }, myPermissions, members: members.map((memberId) => ({ memberId })) },
    ]
    const store = {
      groups: Object.fromEntries([group("g_1", ["AddBots"], []), group("g_2", [], [ATLAS]), group("g_3", [], [])]),
    } as never
    const ids = (botId?: string) => homeGroupChoices(store, botId).map((g) => g.group.id as string)
    assert.deepStrictEqual(ids(), ["g_1"])
    assert.deepStrictEqual(ids(ATLAS), ["g_1", "g_2"])

    assert.isTrue(mayJoin({ kind: "everywhere", homeGroupId: null }, TEAM))
    assert.isTrue(mayJoin({ kind: "group", homeGroupId: TEAM }, TEAM))
    assert.isFalse(mayJoin({ kind: "group", homeGroupId: "g_other" as GroupId }, TEAM))
    assert.isFalse(mayJoin({ kind: "me", homeGroupId: null }, TEAM))
  })
})
