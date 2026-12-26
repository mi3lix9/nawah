import { it } from "@effect/vitest"
import { BOT_AVATARS, type AutomationId, type BotId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld, until, waitFor } from "../../test/bots.ts"
import { person, send, TestApp } from "../../test/support.ts"
import { schedulerRound } from "../automations/AutomationScheduler.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { drawable } from "../bots/avatar.ts"
import { BotService } from "../bots/BotService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { authenticate, handleMcp } from "./mcp.ts"

let ids = 0
const call = (token: string, t3: string, method: string, params?: Record<string, unknown>) =>
  Effect.gen(function* () {
    const auth = yield* authenticate(token, t3, false)
    const r = (yield* handleMcp(auth!.thread, { jsonrpc: "2.0", id: ++ids, method, params })) as {
      result?: {
        tools?: Array<{ name: string; description: string }>
        content?: Array<{ text: string }>
        isError?: boolean
      }
    }
    return r.result!
  })
const tool = (token: string, t3: string, name: string, args: Record<string, unknown> = {}) =>
  Effect.map(call(token, t3, "tools/call", { name, arguments: args }), (r) => ({
    isError: r.isError === true,
    text: r.content?.[0]?.text ?? "",
  }))
const names = (token: string, t3: string) =>
  Effect.map(call(token, t3, "tools/list"), (r) => (r.tools ?? []).map((t) => t.name))

/** The T3 thread of the Bot's latest turn, once T3 confirmed it. */
const latestThread = (botId: BotId) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    waitFor(
      sql<{ t3ThreadId: string | null }>`
        SELECT t3_thread_id FROM bot_turns WHERE bot_id = ${botId} ORDER BY started_at DESC, id DESC LIMIT 1`,
      (rows) => rows[0]?.t3ThreadId != null,
    ).pipe(Effect.map((rows) => rows[0]!.t3ThreadId!)),
  )

it.layer(TestApp, { timeout: 120_000 })("Bot MCP tools for automations, notes and approvals", (it) => {
  it.effect(
    "the owner's turn: notes and automations, but no wake_done; a Bot-made automation needs initiative full",
    () =>
      Effect.gen(function* () {
        const w = yield* botWorld()
        const automations = yield* AutomationService
        yield* send(w.owner.id, w.chat.id, "remember I like tea")
        yield* until(
          () => w.fake.starts().length,
          (n) => n === 1,
        )
        const t3 = yield* latestThread(w.bot.id)
        const listed = yield* names(w.token, t3)
        for (const n of ["notes_read", "notes_write", "automations_list", "automations_create", "approvals_request"])
          expect(listed).toContain(n)
        expect(listed).not.toContain("wake_done")
        expect((yield* tool(w.token, t3, "wake_done", { notify: false })).isError).toBe(true)

        expect(yield* tool(w.token, t3, "notes_write", { notes: "Ann likes tea" })).toEqual({
          isError: false,
          text: "Saved.",
        })
        expect((yield* tool(w.token, t3, "notes_read")).text).toBe("Ann likes tea")

        const create = { name: "Tea time", prompt: "Remind Ann about tea", when: { _tag: "interval", minutes: 60 } }
        const refused = yield* tool(w.token, t3, "automations_create", create)
        expect(refused.isError).toBe(true)
        expect(refused.text).toMatch(/initiative/)
        yield* automations.updateBot(w.owner.id, w.bot.id, { initiative: "full" })
        const made = yield* tool(w.token, t3, "automations_create", create)
        expect(made.isError).toBe(false)
        const id = (JSON.parse(made.text) as { id: AutomationId; createdBy: string; target: unknown }).id
        expect(JSON.parse(made.text)).toMatchObject({ createdBy: "bot", target: { _tag: "bot-chat" } })
        expect(JSON.parse((yield* tool(w.token, t3, "automations_list")).text)).toHaveLength(1)
        expect((yield* tool(w.token, t3, "automations_cancel", { id })).text).toBe("Cancelled.")
      }),
  )

  it.effect("the Bot changes its own avatar when its owner asked, and is told why a drawing is refused", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const bots = yield* BotService
      const sql = yield* SqlClient.SqlClient
      const look = Effect.map(bots.list(w.owner.id), (all) => all.find((b) => b.bot.id === w.bot.id)!.bot.avatar)
      yield* send(w.owner.id, w.chat.id, "be a cat")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      const t3 = yield* latestThread(w.bot.id)
      const set = (args: Record<string, unknown>) => tool(w.token, t3, "avatar_set", args)
      expect((yield* set({ color: "#1f7cf2" })).text).toMatch(/give a shape or a drawing/)
      const cat = BOT_AVATARS.find((a) => a.definition.id === "cat")!
      expect((yield* set({ shape: "cat" })).isError).toBe(false)
      expect(yield* look).toEqual(cat)
      expect((yield* set({ color: "#1f7cf2" })).isError).toBe(false)
      expect(yield* look).toEqual({ ...cat, color: "#1f7cf2" })

      const box = {
        version: 1,
        id: "box",
        name: "Box",
        body: { path: "M20 20 H80 V80 H20 Z" },
        eyes: { x: 50, y: 46, spacing: 15, scale: 1 },
      }
      const refused = yield* set({ drawing: { ...box, eyes: { ...box.eyes, x: 90 } } })
      expect(refused.isError).toBe(true)
      expect(refused.text).toMatch(/can't be drawn/)
      expect((yield* set({ drawing: { ...box, body: { path: "<script>" } } })).isError).toBe(true)
      expect((yield* set({ shape: "cat", drawing: box })).isError).toBe(true)
      expect((yield* look)!.definition.id).toBe("cat")
      expect((yield* set({ drawing: box })).isError).toBe(false)
      expect(yield* look).toEqual({ definition: box, color: "#1f7cf2" })

      // Everyone sees its look: the turn has seen nothing of its owner's alone.
      const [turn] = yield* sql<{ sawPrivate: boolean }>`SELECT saw_private FROM bot_turns WHERE bot_id = ${w.bot.id}`
      expect(turn!.sawPrivate).toBe(false)
      // An agent reading who is in a chat doesn't get the drawings.
      const members = yield* tool(w.token, t3, "conversations_get", { conversationId: w.chat.id })
      expect(members.text).toContain(w.bot.handle)
      expect(members.text).not.toContain('avatar":')
    }),
  )

  it.effect("every ready-made avatar can be drawn", () =>
    Effect.forEach(BOT_AVATARS, (a) => Effect.map(drawable(a), (kept) => expect(kept).toEqual(a))),
  )

  it.effect("someone else's turn: no notes or automations tools", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const groups = yield* GroupService
      const ben = yield* person("ben")
      const { group, room } = yield* groups.create(w.owner.id, "Team", "general", [ben.id])
      yield* groups.addBot(w.owner.id, group.id, w.bot.id)
      yield* send(ben.id, room.conversationId, `@${w.bot.handle} hi`)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      const t3 = yield* latestThread(w.bot.id)
      const listed = yield* names(w.token, t3)
      expect(listed).toContain("approvals_request")
      for (const n of ["notes_read", "notes_write", "automations_create", "wake_done", "avatar_set"])
        expect(listed).not.toContain(n)
      expect((yield* tool(w.token, t3, "notes_read")).isError).toBe(true)
    }),
  )

  it.effect("a wake turn has wake_done, which records notify and the scratch", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const automations = yield* AutomationService
      const sql = yield* SqlClient.SqlClient
      const a = yield* automations.save(w.owner.id, w.bot.id, null, {
        name: "Digest",
        enabled: true,
        when: { _tag: "interval", minutes: 60 },
        prompt: "Sum up",
        target: { _tag: "bot-chat" },
        activeHours: null,
        timeZone: "UTC",
        thread: "continue",
        skipIfNothingNew: true,
      })
      yield* automations.runNow(w.owner.id, a.id, null)
      yield* schedulerRound
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      const t3 = yield* latestThread(w.bot.id)
      expect(yield* names(w.token, t3)).toContain("wake_done")
      const r = yield* tool(w.token, t3, "wake_done", { notify: false, summary: "quiet day", scratch: "last: 12" })
      expect(r).toEqual({ isError: false, text: "Done. Nothing will be posted for this run." })
      const [run] = yield* sql<{ notify: boolean; summary: string }>`
        SELECT notify, summary FROM automation_runs WHERE automation_id = ${a.id}`
      expect(run).toEqual({ notify: false, summary: "quiet day" })
      expect((yield* automations.load(a.id))!.scratch).toBe("last: 12")
      // `thread: "continue"` keeps the T3 thread for the next run.
      yield* w.fake.emit(w.bot.id, (turnId) => ({ _tag: "Completed", turnId, text: "" }))
      yield* automations.runNow(w.owner.id, a.id, null)
      yield* schedulerRound
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
      expect(w.fake.starts()[1]!.t3ThreadId).toBe(t3)
    }),
  )
})
