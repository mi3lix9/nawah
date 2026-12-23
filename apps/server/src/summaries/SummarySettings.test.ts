import { it } from "@effect/vitest"
import { OPEN_RULES, type SummariesRule } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { hear, item, outcome, summariesAs, summaryWorld } from "../../test/summaries.ts"
import { flush, makeAdmin, makeTestApp, person, TestApp } from "../../test/support.ts"
import { BotService } from "../bots/BotService.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { readingRound } from "./ReadingScheduler.ts"

it.layer(TestApp, { timeout: 120_000 })("SummarySettings", (it) => {
  it.effect("off until the owner turns it on, for a Bot that is in the Group", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld({ enabled: false })
      expect(yield* w.annRpc["summaries.groupSettings"]({ botId: w.bot.id })).toEqual([
        {
          botId: w.bot.id,
          groupId: w.group.id,
          enabled: false,
          minMessages: 10,
          perDay: 10,
          followUps: true,
          adminOff: false,
        },
      ])
      expect(yield* w.catRpc["summaries.mine"]({ groupId: w.group.id })).toBeNull()
      const heard = yield* hear(w.cat.id)
      const on = { botId: w.bot.id, groupId: w.group.id, patch: { enabled: true, perDay: 3 } }
      expect(yield* outcome(w.benRpc["summaries.setGroupSettings"](on))).toBe("Forbidden")
      expect(yield* w.annRpc["summaries.setGroupSettings"](on)).toMatchObject({
        enabled: true,
        perDay: 3,
        minMessages: 10,
      })
      yield* flush
      expect(heard).toContainEqual({ _tag: "Changed", what: "group-settings" })
      expect(yield* w.catRpc["summaries.mine"]({ groupId: w.group.id })).toMatchObject({
        botName: "Pony",
        ownerName: "ann",
        followUps: true,
        topics: true,
        nowLine: true,
        dailyStory: true,
      })
    }),
  )

  it.effect("an admin turns summaries off for the whole Group, never on", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const set = (patch: object) => ({ botId: w.bot.id, groupId: w.group.id, patch })
      expect(yield* outcome(w.benRpc["summaries.setGroupSettings"](set({ adminOff: true })))).toBe("Forbidden")
      yield* makeAdmin(w.group.id, w.ben.id)
      expect(yield* outcome(w.benRpc["summaries.setGroupSettings"](set({ perDay: 1 })))).toBe("Forbidden")
      expect(yield* w.benRpc["summaries.setGroupSettings"](set({ adminOff: true }))).toMatchObject({
        adminOff: true,
        enabled: false,
      })
      expect(yield* outcome(w.annRpc["summaries.setGroupSettings"](set({ enabled: true })))).toBe("Forbidden")
      // Lifting it turns nothing back on: that stays the owner's to do.
      expect(yield* w.benRpc["summaries.setGroupSettings"](set({ adminOff: false }))).toMatchObject({ enabled: false })
      expect(yield* outcome(w.annRpc["summaries.setGroupSettings"](set({ enabled: true })))).toBe("ok")
    }),
  )

  it.effect("who reads the settings: the owner every Group, an admin theirs, anyone else none", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const { group: second } = yield* w.groups.create(w.ann.id, "Zoo", "general", [w.ben.id, w.cat.id])
      yield* w.groups.addBot(w.ann.id, second.id, w.bot.id)
      yield* makeAdmin(w.group.id, w.ben.id)
      const groupsOf = (rpc: typeof w.annRpc) =>
        rpc["summaries.groupSettings"]({ botId: w.bot.id }).pipe(Effect.map((all) => all.map((g) => g.groupId)))
      expect(yield* groupsOf(w.annRpc)).toEqual([w.group.id, second.id])
      expect(yield* groupsOf(w.benRpc)).toEqual([w.group.id])
      expect(yield* outcome(groupsOf(w.catRpc))).toBe("Forbidden")
      yield* w.benRpc["summaries.setGroupSettings"]({
        botId: w.bot.id,
        groupId: w.group.id,
        patch: { adminOff: true },
      })
      expect(yield* w.benRpc["summaries.groupSettings"]({ botId: w.bot.id })).toMatchObject([{ adminOff: true }])
    }),
  )

  it.effect("one Bot reads per Group", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const bots = yield* BotService
      const other = yield* bots.create(w.ann.id, {
        connectorId: w.connectorId,
        t3ProjectId: "proj-1" as never,
        handle: `second${Math.random().toString(36).slice(2, 7)}`,
        displayName: "Second",
        replyIn: "mention",
        runtimeMode: "auto",
        model: null,
      })
      const on = { botId: other.id, groupId: w.group.id, patch: { enabled: true } }
      expect(yield* outcome(w.annRpc["summaries.setGroupSettings"](on))).toBe("Invalid")
      yield* w.groups.addBot(w.ann.id, w.group.id, other.id)
      expect(yield* outcome(w.annRpc["summaries.setGroupSettings"](on))).toBe("Conflict")
      yield* w.annRpc["summaries.setGroupSettings"]({ ...on, botId: w.bot.id, patch: { enabled: false } })
      expect(yield* outcome(w.annRpc["summaries.setGroupSettings"](on))).toBe("ok")
    }),
  )

  it.effect("my choices are mine, and only a member has any", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const groupId = w.group.id
      expect(yield* w.catRpc["summaries.setMine"]({ groupId, patch: { topics: false } })).toMatchObject({
        topics: false,
        nowLine: true,
      })
      expect(yield* w.benRpc["summaries.mine"]({ groupId })).toMatchObject({ topics: true })
      const stranger = yield* summariesAs(yield* person("dan"))
      expect(yield* outcome(stranger["summaries.mine"]({ groupId }))).toBe("Forbidden")
      expect(yield* outcome(stranger["summaries.setMine"]({ groupId, patch: {} }))).toBe("Forbidden")
      expect(yield* outcome(stranger["summaries.groupSettings"]({ botId: w.bot.id }))).toBe("Forbidden")
    }),
  )
})

const withRule = (summaries: SummariesRule) =>
  makeTestApp(PhotoStore.layerMemory, { owner: { ...OPEN_SETTINGS, rules: { ...OPEN_RULES, summaries } } })

for (const rule of ["on", "groups"] as const)
  it.layer(withRule(rule), { timeout: 120_000 })(`NAWAH_SUMMARIES=${rule}`, (it) => {
    it.effect("Groups are read", () =>
      Effect.gen(function* () {
        const w = yield* summaryWorld()
        const [first] = yield* w.talk(10)
        yield* w.reading([item([first!.id])])
        expect(yield* w.catRpc["privateMessages.list"]({ conversationId: w.cid })).toHaveLength(1)
        expect(yield* w.catRpc["summaries.nowLines"]()).toHaveLength(1)
      }),
    )
  })

it.layer(withRule("off"), { timeout: 120_000 })("NAWAH_SUMMARIES=off", (it) => {
  it.effect("nothing is made, returned or changed, even with rows from before", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const [first] = yield* w.talk(10)
      const { cid, sql } = w
      // As a server left it that had summaries on yesterday.
      yield* sql`INSERT INTO bot_places (bot_id, group_id, summaries, summaries_min) VALUES (${w.bot.id}, ${w.group.id}, true, 10)`
      yield* sql`
        INSERT INTO readings (id, conversation_id, group_id, bot_id, state, through_seq, main_seq, now_line, created_at)
        SELECT 'rd_old', ${cid}, ${w.group.id}, ${w.bot.id}, 'published', 1, last_main_seq, 'Old line', 1
        FROM conversations WHERE id = ${cid}`
      yield* sql`
        INSERT INTO reading_items (id, reading_id, conversation_id, position, kind, title, text, created_at)
        VALUES ('ri_old', 'rd_old', ${cid}, 0, 'fyi', 'Old', 'Old', 1)`
      yield* sql`INSERT INTO reading_item_sources (item_id, message_id) VALUES ('ri_old', ${first!.id})`
      yield* sql`
        INSERT INTO private_messages (id, conversation_id, bot_id, person_id, kind, content, after_seq, created_at)
        VALUES ('pm_old', ${cid}, ${w.bot.id}, ${w.cat.id}, 'topics', '{"itemIds":["ri_old"],"unread":10}'::jsonb, 0, 1)`
      expect(yield* w.catRpc["privateMessages.list"]({ conversationId: cid })).toEqual([])
      expect(yield* w.catRpc["summaries.nowLines"]()).toEqual([])
      expect(yield* w.catRpc["summaries.mine"]({ groupId: w.group.id })).toBeNull()
      expect(yield* w.annRpc["summaries.groupSettings"]({ botId: w.bot.id })).toEqual([])
      expect(yield* outcome(w.askAs(w.catRpc, "What happened?"))).toBe("Forbidden")
      const on = { botId: w.bot.id, groupId: w.group.id, patch: { enabled: true } }
      expect(yield* outcome(w.annRpc["summaries.setGroupSettings"](on))).toBe("Forbidden")
      yield* readingRound
      expect(yield* sql`SELECT 1 FROM readings WHERE id <> 'rd_old'`).toEqual([])
      expect(w.fake.starts()).toEqual([])
    }),
  )
})
