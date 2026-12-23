import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { LiveEvent } from "./events.ts"
import { NewPushDevice, PushNotice, PushReason, PushRpcs } from "./push.ts"

describe("push contract", () => {
  it("takes a browser's subscription as `toJSON` gives it, and an Android token", () => {
    const decode = Schema.decodeUnknownSync(NewPushDevice)
    const web = { _tag: "web", endpoint: "https://push.example.com/x", keys: { p256dh: "a", auth: "b" } }
    expect(decode({ ...web, expirationTime: null })).toEqual(web)
    expect(decode({ _tag: "android", token: "t" })).toEqual({ _tag: "android", token: "t" })
    expect(() => decode({ _tag: "android", token: "" })).toThrow()
    expect(() => decode({ ...web, endpoint: `https://a.b/${"x".repeat(2048)}` })).toThrow()
  })

  it("a notice survives JSON, for every reason", () => {
    for (const reason of ["message", "mention", "reply", "about-me", "words", "approval"] as const) {
      const notice = {
        v: 1,
        tag: "c_1",
        title: "Ann",
        body: "hi",
        hidden: false,
        reason,
        muted: false,
        unread: 1,
        conversationId: "c_1",
        threadRootId: null,
        messageId: "m_1",
        approvalId: null,
      }
      expect(Schema.decodeUnknownSync(PushNotice)(JSON.parse(JSON.stringify(notice)))).toEqual(notice)
    }
    expect(() => Schema.decodeUnknownSync(PushReason)("other")).toThrow()
  })

  it("is a group of its own: nothing of it is in the live stream installed apps decode", () => {
    expect([...PushRpcs.requests.keys()].every((tag) => tag.startsWith("push."))).toBe(true)
    expect(() => Schema.decodeUnknownSync(LiveEvent)({ _tag: "PushNotice" })).toThrow()
  })
})
