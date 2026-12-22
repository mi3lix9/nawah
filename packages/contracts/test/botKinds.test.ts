import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { Bot, BotGroupPlace } from "../src/bot.ts"
import { AgentRpcs, NawahRpcs } from "../src/rpc.ts"

const decode = (schema: Schema.Top, value: unknown) =>
  Schema.decodeUnknownSync(Schema.toCodecJson(schema) as never)(value) as Record<string, unknown>

const oldBot = {
  id: "b_1",
  ownerId: "p_1",
  handle: "pony",
  displayName: "Pony",
  connectorId: "k_1",
  t3ProjectId: "proj",
  t3ProjectName: "Proj",
  replyIn: "mention",
  chatMode: "threads",
  runtimeMode: "auto",
  model: null,
  photoUpdatedAt: null,
  createdAt: 1,
}

describe("wire: Bot kinds", () => {
  it("a Bot and a place from an older server", () => {
    expect(decode(Bot, oldBot)).toMatchObject({ kind: "everywhere", homeGroupId: null })
    const place = { botId: "b_1", groupId: "g_1", groupName: "Team", mode: null, memberMode: null, limitMode: "auto" }
    expect(decode(BotGroupPlace, place)).toEqual({ ...place, replyIn: null, useAccess: null, instructions: "" })
  })
  it("what an older app sends still decodes", () => {
    const create = {
      connectorId: "k_1",
      t3ProjectId: null,
      handle: "pony",
      displayName: "Pony",
      replyIn: "mention",
      runtimeMode: "auto",
      model: null,
    }
    expect(decode(NawahRpcs.requests.get("bots.create")!.payloadSchema, create)).toEqual(create)
    const payload = (tag: "agents.notes" | "agents.setNotes" | "bots.setPlace") =>
      AgentRpcs.requests.get(tag)!.payloadSchema
    expect(decode(payload("agents.notes"), { botId: "b_1" })).toEqual({ botId: "b_1" })
    expect(decode(payload("agents.setNotes"), { botId: "b_1", notes: "x" })).toEqual({ botId: "b_1", notes: "x" })
    const patch = { botId: "b_1", groupId: "g_1", patch: { mode: "auto" } }
    expect(decode(payload("bots.setPlace"), patch)).toEqual(patch)
  })
  it("a Group's instructions have a limit", () => {
    const set = (instructions: string) => () =>
      decode(AgentRpcs.requests.get("bots.setPlace")!.payloadSchema, {
        botId: "b_1",
        groupId: "g_1",
        patch: { instructions },
      })
    expect(set("x".repeat(4_000))).not.toThrow()
    expect(set("x".repeat(4_001))).toThrow()
  })
})
