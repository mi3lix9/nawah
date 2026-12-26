import { it } from "@effect/vitest"
import { NAWAH_TOOLS, type ToolGroup } from "@nawah/contracts"
import { Effect } from "effect"
import { describe, expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { desk, scopeWorld } from "../../test/desk.ts"
import { send, TestApp } from "../../test/support.ts"
import { cardFor, cardOf } from "./cards.ts"
import { botTools, BOT_TOOL_GROUPS, byTool } from "./tools.ts"
import { TEAM_TOOLS } from "./teamTools.ts"
import { AGENT_TOOL_NAMES } from "./agentTools.ts"

const FREE = [
  "approvals_request",
  "avatar_set",
  "bots_ask",
  "bots_roster",
  "nawah_context",
  "notes_read",
  "people_search",
  "wake_done",
]
const HERE = [
  "automations_list",
  "conversations_get",
  "groups_get",
  "groups_members",
  "home_list",
  "messages_list",
  "messages_search",
  "roles_list",
  "threads_inConversation",
  "threads_list",
]

describe("which of our tools need a provider card", () => {
  const all = ["nawah_context", ...botTools().map((t) => t.name), ...TEAM_TOOLS.map((t) => t.name), ...AGENT_TOOL_NAMES]
  const having = (card: "none" | "here" | "ask") => all.filter((t) => cardOf(t) === card).sort()

  it("the list the app has words for is the list there is", () =>
    expect([...all, "media_upload"].sort()).toEqual([...NAWAH_TOOLS].sort()))

  it("only what reports on its own turn, reads, or this server checks itself goes without one", () => {
    expect(having("none")).toEqual(FREE)
    expect(having("here")).toEqual(HERE)
    expect(having("ask")).toHaveLength(all.length - FREE.length - HERE.length)
  })

  it("an endpoint that isn't a read always asks", () => {
    const read: ToolGroup = "read"
    for (const [tool, tag] of byTool) if (BOT_TOOL_GROUPS[tag] !== read) expect(cardOf(tool), tool).toBe("ask")
  })

  it.each(["media_upload", "automations_delete", "wake_done_all", "Wake_done", "toString", "__proto__", ""])(
    "a tool nobody placed asks: %s",
    (tool) => expect(cardOf(tool)).toBe("ask"),
  )
})

const needsNoCard = (...a: Parameters<typeof cardFor>) => Effect.map(cardFor(...a), (card) => card === "none")

it.layer(TestApp, { timeout: 120_000 })("a call of ours that waits for the provider's approval", (it) => {
  it.effect("the owner's turn in a Group room reads that room without a card; anything further asks", () =>
    Effect.gen(function* () {
      const w = yield* scopeWorld
      const turn = yield* w.started(send(w.owner.id, w.cid, `@${w.a.handle} who is here?`))
      const free = (name: string, input: unknown = {}) =>
        needsNoCard(w.connectorId, w.a.id, turn.turnId, { name, input })
      const list = { conversationId: w.cid, beforeSeq: null, limit: 20 }
      expect(yield* free("messages_list", list)).toBe(true)
      expect(yield* free("groups_members", { groupId: w.group.id })).toBe(true)
      expect(yield* free("notes_read")).toBe(true)
      expect(yield* free("bots_ask", { handle: w.b.handle, task: "look" })).toBe(true)
      // The owner's Bot Chat is within its reach, and what it says there isn't for the room.
      expect(yield* free("messages_list", { ...list, conversationId: w.chat.id })).toBe(false)
      expect(yield* free("home_list")).toBe(false)
      expect(yield* free("automations_list")).toBe(false)
      // Arguments that aren't whole say nothing of where it reads.
      for (const input of [{}, null, "x", { beforeSeq: null }]) expect(yield* free("messages_list", input)).toBe(false)
      for (const tool of ["messages_send", "notes_write", "automations_create", "groups_createInvite", "nope"])
        expect(yield* free(tool, list)).toBe(false)
      // Another computer can't vouch for this turn, and a turn that is over needs nothing.
      const other = yield* botWorld()
      expect(yield* needsNoCard(other.connectorId, w.a.id, turn.turnId, { name: "wake_done", input: {} })).toBe(false)
      yield* w.finish(w.a.id, turn.turnId, "All here")
      expect(yield* free("nawah_context")).toBe(false)
    }),
  )

  it.effect("in the owner's own Bot Chat every read goes without a card", () =>
    Effect.gen(function* () {
      const w = yield* scopeWorld
      const turn = yield* w.started(send(w.owner.id, w.chat.id, "catch me up"))
      const free = (name: string, input: unknown = {}) =>
        needsNoCard(w.connectorId, w.a.id, turn.turnId, { name, input })
      expect(yield* free("home_list")).toBe(true)
      expect(yield* free("messages_list", { conversationId: w.cid, beforeSeq: null, limit: 20 })).toBe(true)
      expect(yield* free("messages_send", { conversationId: w.cid })).toBe(false)
      // At the owner's level, but where someone else reads the answer: only that chat.
      yield* w.sql`UPDATE participants SET member_id = ${w.ben.id}
                   WHERE conversation_id = ${w.chat.id} AND member_id = ${w.owner.id}`
      expect(yield* free("home_list")).toBe(false)
      expect(yield* free("messages_list", { conversationId: w.cid, beforeSeq: null, limit: 20 })).toBe(false)
    }),
  )

  it.effect("a visitor's turn reads their Thread alone, and may hand on; a member's stays in the Group", () =>
    Effect.gen(function* () {
      const d = yield* desk
      const turn = yield* d.started(d.visit("a", `@${d.a.handle} refund me`))
      const free = (name: string, input: unknown = {}) =>
        needsNoCard(d.connectorId, d.a.id, turn.turnId, { name, input })
      const root = yield* d.rootOf(turn.turnId)
      expect(yield* free("threads_list", { rootMessageId: root, beforeSeq: null, limit: 20 })).toBe(true)
      expect(yield* free("bots_ask", { handle: d.b.handle, task: "look" })).toBe(true)
      const other = yield* send(d.owner.id, d.cid, "between us")
      expect(yield* free("threads_list", { rootMessageId: other.id, beforeSeq: null, limit: 20 })).toBe(false)
      const list = { conversationId: d.cid, beforeSeq: null, limit: 20 }
      for (const [tool, input] of [
        ["messages_list", list],
        ["groups_members", { groupId: d.group.id }],
        ["home_list", {}],
        ["automations_list", {}],
        ["messages_send", list],
      ] as const)
        expect(yield* free(tool, input), tool).toBe(false)
      yield* d.finish(d.a.id, turn.turnId, "Sure")

      const bens = yield* d.started(send(d.ben.id, d.cid, `@${d.a.handle} hello`))
      const his = (name: string, input: unknown) => needsNoCard(d.connectorId, d.a.id, bens.turnId, { name, input })
      expect(yield* his("messages_list", list)).toBe(true)
      expect(yield* his("messages_list", { ...list, conversationId: d.chat.id })).toBe(false)
    }),
  )
})
