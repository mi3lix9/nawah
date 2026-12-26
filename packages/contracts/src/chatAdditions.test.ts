import { expect, it } from "vitest"
import { Schema } from "effect"
import { Conversation, LiveEvent, Message, Status } from "./index.ts"

/** Payloads as a server from before Chat requests, `messages.hide` and `dndUntil` sends them. */
const conversation = { id: "c_1", kind: "chat", roomId: null, groupId: null, botId: null, createdAt: 1 }
const message = {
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
const presence = { presence: "dnd", dnd: true, custom: null }

it("an older server's payloads decode with the defaults", () => {
  expect(Schema.decodeUnknownSync(Conversation)(conversation).request).toBeNull()
  expect(Schema.decodeUnknownSync(Message)(message).hidden).toBe(false)
  expect(Schema.decodeUnknownSync(Status)({ personId: "p_1", ...presence }).dndUntil).toBeNull()
  expect(Schema.decodeUnknownSync(LiveEvent)({ _tag: "PresenceChanged", memberId: "p_1", ...presence })).toMatchObject({
    dndUntil: null,
  })
})

it("the new fields come through", () => {
  const request = { from: "p_1", to: "p_2" }
  expect(Schema.decodeUnknownSync(Conversation)({ ...conversation, request }).request).toEqual(request)
  expect(Schema.decodeUnknownSync(Message)({ ...message, hidden: true }).hidden).toBe(true)
  expect(Schema.decodeUnknownSync(Status)({ personId: "p_1", ...presence, dndUntil: 9 }).dndUntil).toBe(9)
})
