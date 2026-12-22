import { it } from "@effect/vitest"
import {
  AUTOMATION_FAILURE_LIMIT,
  DEFAULT_GATES,
  MAX_BOT_MADE_AUTOMATIONS,
  type AutomationDraft,
  type AutomationId,
  type AutomationRunId,
  type BotId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { eventually, flush, groupWith, listen, makeAdmin, person, send, TestApp } from "../../test/support.ts"
import { BotService } from "../bots/BotService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { OverwriteService } from "../groups/OverwriteService.ts"
import { AutomationService, WEBHOOK_EVERY_MS } from "./AutomationService.ts"

const tag = <A, E extends { _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.flip(self).pipe(Effect.map((e) => e._tag))

const draft = (over: Partial<AutomationDraft> = {}): AutomationDraft => ({
  name: "Morning brief",
  enabled: true,
  when: { _tag: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: "09:00" },
  prompt: "Tell me what's on today",
  target: { _tag: "bot-chat" },
  activeHours: null,
  timeZone: "Asia/Riyadh",
  thread: "fresh",
  skipIfNothingNew: false,
  ...over,
})

it.layer(TestApp, { timeout: 120_000 })("AutomationService", (it) => {
  it.effect("the owner saves, lists and deletes; next time follows the zone; live events reach the owner", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const { owner, bot } = yield* botWorld()
      const seen = yield* listen(owner.id)
      const saved = yield* automations.save(owner.id, bot.id, null, draft())
      expect(saved.id).toMatch(/^au_/)
      expect(saved).toMatchObject({ createdBy: "owner", failures: 0, webhookUrl: null, lastOutcome: null })
      // The TestClock starts at 0 (Thursday 1970-01-01, 03:00 in Riyadh): 09:00 Riyadh that day is 06:00 UTC.
      expect(saved.nextAt).toBe(6 * 3_600_000)
      expect(yield* automations.list(owner.id, bot.id)).toEqual([saved])
      expect(seen.some((e) => e._tag === "AutomationUpserted" && e.automation.id === saved.id)).toBe(true)

      const off = yield* automations.save(owner.id, bot.id, saved.id, draft({ enabled: false }))
      expect(off.nextAt).toBeNull()
      yield* automations.remove(owner.id, saved.id)
      expect(yield* automations.list(owner.id, bot.id)).toEqual([])
      expect(seen.some((e) => e._tag === "AutomationRemoved" && e.id === saved.id)).toBe(true)
    }),
  )

  it.effect("only the Bot's owner: anyone else gets Forbidden for the Bot and NotFound for its automations", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const { owner, bot } = yield* botWorld()
      const ben = yield* person("ben")
      const saved = yield* automations.save(owner.id, bot.id, null, draft())
      expect(yield* tag(automations.list(ben.id, bot.id))).toBe("Forbidden")
      expect(yield* tag(automations.save(ben.id, bot.id, null, draft()))).toBe("Forbidden")
      expect(yield* tag(automations.activity(ben.id, bot.id))).toBe("Forbidden")
      expect(yield* tag(automations.notes(ben.id, bot.id, null))).toBe("Forbidden")
      expect(yield* tag(automations.setNotes(ben.id, bot.id, null, "x"))).toBe("Forbidden")
      expect(yield* tag(automations.updateBot(ben.id, bot.id, { initiative: "off" }))).toBe("Forbidden")
      expect(yield* tag(automations.remove(ben.id, saved.id))).toBe("NotFound")
      expect(yield* tag(automations.runs(ben.id, saved.id, null))).toBe("NotFound")
      expect(yield* tag(automations.runNow(ben.id, saved.id, null))).toBe("NotFound")
      expect(yield* tag(automations.rotateWebhook(ben.id, saved.id))).toBe("NotFound")
    }),
  )

  it.effect("drafts are checked: the zone, a past once, and where it posts", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const { owner, bot } = yield* botWorld()
      const groups = yield* GroupService
      expect(yield* tag(automations.save(owner.id, bot.id, null, draft({ timeZone: "Mars/Base" })))).toBe("Invalid")
      yield* TestClock.adjust("1 hour")
      expect(
        yield* tag(automations.save(owner.id, bot.id, null, draft({ when: { _tag: "once", at: 1000 as never } }))),
      ).toBe("Invalid")
      // A room the Bot isn't in.
      const g = yield* groupWith(["omar"])
      expect(
        yield* tag(
          automations.save(
            owner.id,
            bot.id,
            null,
            draft({ target: { _tag: "conversation", conversationId: g.rooms[0]!.conversationId } }),
          ),
        ),
      ).toBe("Invalid")
      // An event in a Group the Bot isn't in.
      expect(
        yield* tag(
          automations.save(
            owner.id,
            bot.id,
            null,
            draft({ when: { _tag: "event", event: "member-joined", groupId: g.group.id, roomId: null } }),
          ),
        ),
      ).toBe("Invalid")
      // In-place only for events.
      expect(yield* tag(automations.save(owner.id, bot.id, null, draft({ target: { _tag: "in-place" } })))).toBe(
        "Invalid",
      )
      // The owner's own Group with the Bot in it is fine.
      const { group, room } = yield* groups.create(owner.id, "Mine", "general", [])
      yield* groups.addBot(owner.id, group.id, bot.id)
      const ok = yield* automations.save(
        owner.id,
        bot.id,
        null,
        draft({ target: { _tag: "conversation", conversationId: room.conversationId } }),
      )
      expect(ok.target).toEqual({ _tag: "conversation", conversationId: room.conversationId })
    }),
  )

  it.effect(
    "a Bot makes its own only with initiative full, at most MAX_BOT_MADE_AUTOMATIONS, and cancels only those",
    () =>
      Effect.gen(function* () {
        const automations = yield* AutomationService
        const { owner, bot } = yield* botWorld()
        const follow = draft({ when: { _tag: "interval", minutes: 60 } })
        expect(yield* tag(automations.createByBot(bot.id, follow))).toBe("Forbidden")
        yield* automations.updateBot(owner.id, bot.id, { initiative: "full" })
        const mine = yield* automations.createByBot(bot.id, follow)
        expect(mine).toMatchObject({ createdBy: "bot", webhookUrl: null })
        expect(yield* tag(automations.createByBot(bot.id, draft({ when: { _tag: "webhook" } })))).toBe("Invalid")
        for (let i = 1; i < MAX_BOT_MADE_AUTOMATIONS; i++) yield* automations.createByBot(bot.id, follow)
        expect(yield* tag(automations.createByBot(bot.id, follow))).toBe("Invalid")
        // The owner's own count separately.
        const owners = yield* automations.save(owner.id, bot.id, null, draft())
        expect(yield* tag(automations.cancelByBot(bot.id, owners.id))).toBe("Forbidden")
        yield* automations.cancelByBot(bot.id, mine.id)
        expect((yield* automations.listForBot(bot.id)).some((a) => a.id === mine.id)).toBe(false)
      }),
  )

  it.effect(
    "webhook: URL only for the owner, wrong secret is not found, one run per 10 s, rotate kills the old URL",
    () =>
      Effect.gen(function* () {
        const automations = yield* AutomationService
        const { owner, bot } = yield* botWorld()
        const hook = yield* automations.save(owner.id, bot.id, null, draft({ when: { _tag: "webhook" } }))
        expect(hook.nextAt).toBeNull()
        const url = hook.webhookUrl!
        expect(url).toMatch(new RegExp(`/api/hooks/automations/${hook.id}/[A-Za-z0-9_-]{20,}$`))
        expect((yield* automations.listForBot(bot.id))[0]!.webhookUrl).toBeNull()
        const secret = url.split("/").at(-1)!
        expect((yield* automations.webhook(hook.id, "nope", "{}")).result).toBe("not-found")
        expect((yield* automations.webhook("au_unknown", secret, "{}")).result).toBe("not-found")
        const first = yield* automations.webhook(hook.id, secret, '{"order":42}')
        expect(first.result).toBe("accepted")
        expect((yield* automations.webhook(hook.id, secret, "{}")).result).toBe("rate-limited")
        yield* TestClock.adjust(WEBHOOK_EVERY_MS)
        expect((yield* automations.webhook(hook.id, secret, "{}")).result).toBe("accepted")
        const sql = yield* SqlClient.SqlClient
        const [run] = yield* sql<{
          payload: string
          reason: string
        }>`SELECT payload, reason FROM automation_runs WHERE id = ${first.runId}`
        expect(run).toEqual({ payload: '{"order":42}', reason: "Webhook" })

        const rotated = yield* automations.rotateWebhook(owner.id, hook.id)
        expect(rotated.webhookUrl).not.toBe(url)
        yield* TestClock.adjust(WEBHOOK_EVERY_MS)
        expect((yield* automations.webhook(hook.id, secret, "{}")).result).toBe("not-found")
        expect(
          yield* tag(
            automations.rotateWebhook(owner.id, (yield* automations.save(owner.id, bot.id, null, draft())).id),
          ),
        ).toBe("Invalid")
      }),
  )

  it.effect("a Group's automations: for its admins (webhook URLs only for their own Bots)", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const groups = yield* GroupService
      const { owner, bot } = yield* botWorld()
      const { group } = yield* groups.create(owner.id, "Mine", "general", [])
      yield* groups.addBot(owner.id, group.id, bot.id)
      const member = yield* person("mia")
      const invite = yield* groups.createInvite(owner.id, group.id, 3_600_000, null)
      yield* groups.join(member.id, invite.code)
      const ev = yield* automations.save(
        owner.id,
        bot.id,
        null,
        draft({ when: { _tag: "event", event: "member-joined", groupId: group.id, roomId: null } }),
      )
      expect(yield* tag(automations.inGroup(member.id, group.id))).toBe("Forbidden")
      expect((yield* automations.inGroup(owner.id, group.id)).map((a) => a.id)).toEqual([ev.id])
      yield* makeAdmin(group.id, member.id)
      expect((yield* automations.inGroup(member.id, group.id)).map((a) => a.id)).toEqual([ev.id])
    }),
  )

  it.effect("notes and the Bot's agent settings", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const bots = yield* BotService
      const { owner, bot } = yield* botWorld()
      expect(yield* automations.notes(owner.id, bot.id, null)).toBe("")
      yield* automations.setNotes(owner.id, bot.id, null, "# Ann\nLikes short answers")
      expect(yield* automations.botNotes(bot.id, null)).toBe("# Ann\nLikes short answers")
      expect(yield* tag(automations.setBotNotes(bot.id, null, "x".repeat(20_001)))).toBe("Invalid")
      const gates = { ...DEFAULT_GATES, proactivePost: "always" as const }
      const teamLimits = { steps: 6, botsPerMessage: 2, pingPong: 1 }
      const updated = yield* automations.updateBot(owner.id, bot.id, {
        initiative: "full",
        gates,
        role: "  Answers billing questions ",
        askAccess: "group",
        teamLimits,
      })
      const saved = { initiative: "full", gates, role: "Answers billing questions", askAccess: "group", teamLimits }
      expect(updated).toMatchObject(saved)
      const listed = (yield* bots.list(owner.id)).find((b) => b.bot.id === bot.id)!
      expect(listed.bot).toMatchObject(saved)
      // Left-out keys stay.
      expect(yield* automations.updateBot(owner.id, bot.id, { askAccess: "none" })).toMatchObject({
        ...saved,
        askAccess: "none",
      })
    }),
  )

  it.effect(
    "failed runs in a row turn it off and tell the owner in the Bot chat; silent runs back a check-in off",
    () =>
      Effect.gen(function* () {
        const automations = yield* AutomationService
        const sql = yield* SqlClient.SqlClient
        const { owner, bot, chat } = yield* botWorld()
        const a = yield* automations.save(owner.id, bot.id, null, draft())
        const end = (outcome: "failed" | "silent" | "posted", id: AutomationId = a.id) =>
          Effect.gen(function* () {
            const run = (yield* automations.queueRun(id, { reason: "test" }))!
            yield* automations.finishRun(run.id as AutomationRunId, { outcome })
            return run
          })
        for (let i = 0; i < AUTOMATION_FAILURE_LIMIT; i++) yield* end("failed")
        const after = (yield* automations.load(a.id))!
        expect(after).toMatchObject({
          enabled: false,
          nextAt: null,
          failures: AUTOMATION_FAILURE_LIMIT,
          lastOutcome: "failed",
        })
        const notes = yield* sql<{ body: string }>`
        SELECT body FROM messages WHERE conversation_id = ${chat.id} AND kind = 'system' AND ref = 'automation-off'`
        expect(notes).toHaveLength(1)
        expect(notes[0]!.body).toContain("Morning brief")

        const checkIn = yield* automations.save(
          owner.id,
          bot.id,
          null,
          draft({ name: "Check-in", when: { _tag: "check-in", minutes: 30 } }),
        )
        for (let i = 0; i < 3; i++) yield* end("silent", checkIn.id)
        const t = (yield* sql<{ lastRunAt: number }>`SELECT last_run_at FROM automations WHERE id = ${checkIn.id}`)[0]!
        const backed = (yield* automations.load(checkIn.id))!
        // Three silent runs: the 30-minute interval doubles.
        expect(backed.nextAt! - t.lastRunAt).toBe(60 * 60_000)
        yield* end("posted", checkIn.id)
        const [streak] = yield* sql<{
          silentStreak: number
        }>`SELECT silent_streak FROM automations WHERE id = ${checkIn.id}`
        expect(streak!.silentStreak).toBe(0)
      }),
  )

  it.effect("runs page newest first; activity shows upcoming and recent", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const { owner, bot } = yield* botWorld()
      const a = yield* automations.save(owner.id, bot.id, null, draft())
      const r1 = (yield* automations.queueRun(a.id, { reason: "one" }))!
      yield* TestClock.adjust("1 second")
      const r2 = (yield* automations.queueRun(a.id, { reason: "two" }))!
      yield* automations.finishRun(r1.id, { outcome: "posted" })
      expect((yield* automations.runs(owner.id, a.id, null)).map((r) => r.id)).toEqual([r2.id, r1.id])
      expect((yield* automations.runs(owner.id, a.id, r2.startedAt)).map((r) => r.id)).toEqual([r1.id])
      const activity = yield* automations.activity(owner.id, bot.id as BotId)
      expect(activity.running.map((r) => r.id)).toEqual([r2.id])
      expect(activity.recent.map((r) => r.id)).toEqual([r1.id])
      expect(activity.upcoming).toEqual([{ automationId: a.id, name: a.name, at: a.nextAt }])
      expect(activity.teamRuns).toEqual([])
    }),
  )

  it.effect("an event automation watches only rooms its Bot's owner can see, then and at every event", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const groups = yield* GroupService
      const overwrites = yield* OverwriteService
      const sql = yield* SqlClient.SqlClient
      const { owner: ann, bot } = yield* botWorld()
      const cat = yield* person("cat")
      const { group, room: general } = yield* groups.create(cat.id, "Shop", "general", [])
      const secret = yield* groups.createRoom(cat.id, group.id, "secret", null, null, null)
      const invite = yield* groups.createInvite(cat.id, group.id, 3_600_000, null)
      yield* groups.join(ann.id, invite.code)
      yield* groups.addBot(ann.id, group.id, bot.id)
      // Ann can't see #secret; her Bot can.
      yield* overwrites.set(cat.id, { kind: "room", id: secret.id }, { kind: "member", id: ann.id }, [], ["ViewRoom"])
      const watch = (roomId: string | null) =>
        draft({ when: { _tag: "event", event: "new-message", groupId: group.id, roomId: roomId as never } })
      expect(yield* tag(automations.save(ann.id, bot.id, null, watch(secret.id)))).toBe("Invalid")
      expect(yield* tag(automations.save(ann.id, bot.id, null, watch(null)))).toBe("Invalid")
      const a = yield* automations.save(ann.id, bot.id, null, watch(general.id))

      const runs = sql<{
        n: number
      }>`SELECT count(*)::int AS n FROM automation_runs WHERE automation_id = ${a.id}`.pipe(Effect.map((r) => r[0]!.n))
      yield* send(cat.id, general.conversationId, "first")
      yield* eventually(runs, (n) => n === 1)
      expect(yield* runs).toBe(1)
      // Ann loses #general: its events no longer reach her Bot's automation.
      yield* overwrites.set(cat.id, { kind: "room", id: general.id }, { kind: "member", id: ann.id }, [], ["ViewRoom"])
      yield* send(cat.id, general.conversationId, "second")
      yield* flush
      expect(yield* runs).toBe(1)
    }),
  )
})
