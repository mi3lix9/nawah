import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { findLinks, firstLink } from "./link.ts"
import { Message } from "./message.ts"

describe("link previews", () => {
  it("decodes a message from a server that doesn't know link previews", () => {
    const old = {
      id: "m_1",
      conversationId: "c_1",
      seq: 1,
      authorId: "p_1",
      kind: "text",
      body: "https://example.com",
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
    expect(Schema.decodeUnknownSync(Message)(old).linkPreview).toBeNull()
  })

  it("finds https links in order, once each, without trailing punctuation", () => {
    expect(findLinks("see https://a.com/x. and (https://b.com/y), https://a.com/x!")).toEqual([
      "https://a.com/x",
      "https://b.com/y",
    ])
    expect(findLinks("[docs](https://en.wikipedia.org/wiki/Foo_(bar))")).toEqual([
      "https://en.wikipedia.org/wiki/Foo_(bar)",
    ])
  })

  it("skips http, code and bare https://", () => {
    expect(findLinks("http://a.com `https://b.com` https:// ```\nhttps://c.com\n```")).toEqual([])
    expect(firstLink("no links")).toBeNull()
  })
})
