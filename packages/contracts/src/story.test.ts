import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { Message } from "./message.ts"
import { StoryId } from "./story.ts"

const oldMessage = {
  id: "m_1",
  conversationId: "c_1",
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
  threadClosedAt: null,
  threadClosedBy: null,
  botTurnId: null,
  ref: null,
  streaming: false,
  editedAt: null,
  deletedAt: null,
  createdAt: 1,
}

describe("stories", () => {
  it("decodes a message from a server that doesn't know stories", () => {
    const m = Schema.decodeUnknownSync(Message)(oldMessage)
    expect(m.story).toBeNull()
  })

  it("only takes st_ ids", () => {
    expect(Schema.is(StoryId)("st_0193c5e2-0000-7000-8000-000000000000")).toBe(true)
    expect(Schema.is(StoryId)("m_1")).toBe(false)
  })
})
