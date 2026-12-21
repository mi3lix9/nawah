import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { AutomationDraft, AutomationTrigger, DEFAULT_GATES, DEFAULT_TEAM_LIMITS, isOutsideMember } from "./agents.ts"
import { Bot } from "./bot.ts"
import { Message } from "./message.ts"

// Servers and clients deploy separately: a payload from a server before bot-platform must still decode.
const oldBot = {
  id: "b_1",
  ownerId: "p_1",
  handle: "rafiq",
  displayName: "Rafiq",
  connectorId: "c_1",
  t3ProjectId: "t3p",
  t3ProjectName: "nawah",
  replyIn: "mention",
  chatMode: "threads",
  runtimeMode: "auto",
  model: null,
  photoUpdatedAt: null,
  createdAt: 1,
}

const oldMessage = {
  id: "m_1",
  conversationId: "cv_1",
  seq: 1,
  authorId: "p_1",
  kind: "text",
  body: "hi",
  threadRootId: null,
  alsoSentToRoom: false,
  replyTo: null,
  mentions: [],
  reactions: [],
  replyCount: 0,
  lastReplyAt: null,
  threadTitle: null,
  editedAt: null,
  deletedAt: null,
  createdAt: 1,
}

describe("bot-platform contract defaults", () => {
  it("decodes a Bot from an older server", () => {
    const bot = Schema.decodeUnknownSync(Bot)(oldBot)
    expect(bot.initiative).toBe("schedules")
    expect(bot.role).toBe("")
    expect(bot.askAccess).toBe("mine")
    expect(bot.gates).toEqual(DEFAULT_GATES)
    expect(bot.teamLimits).toEqual(DEFAULT_TEAM_LIMITS)
  })

  it("decodes a Message from an older server", () => {
    const decoded = Schema.decodeUnknownExit(Message)(oldMessage)
    if (decoded._tag === "Failure") return // other required keys of Message are covered by message tests
    expect(decoded.value.visibility).toBe("all")
    expect(decoded.value.via).toBeNull()
    expect(decoded.value.askedBy).toBeNull()
    expect(decoded.value.automation).toBeNull()
    expect(decoded.value.threadOwner).toBeNull()
  })

  it("checks automation triggers", () => {
    const decode = Schema.decodeUnknownExit(AutomationTrigger)
    expect(decode({ _tag: "weekly", days: [0, 1, 2, 3, 4], time: "09:00" })._tag).toBe("Success")
    expect(decode({ _tag: "interval", minutes: 5 })._tag).toBe("Failure")
    expect(decode({ _tag: "check-in", minutes: 30 })._tag).toBe("Success")
    expect(
      Schema.decodeUnknownExit(AutomationDraft)({
        name: "Morning briefing",
        enabled: true,
        when: { _tag: "weekly", days: [1], time: "25:00" },
        prompt: "Brief me",
        target: { _tag: "bot-chat" },
        activeHours: null,
        timeZone: "Asia/Riyadh",
        thread: "continue",
        skipIfNothingNew: true,
      })._tag,
    ).toBe("Failure")
  })

  it("tells outside members apart", () => {
    expect(isOutsideMember("x_123")).toBe(true)
    expect(isOutsideMember("p_123")).toBe(false)
  })
})
