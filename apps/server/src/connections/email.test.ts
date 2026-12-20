import { describe, expect, it } from "vitest"
import { bareId, normalizeSubject, parseFrom, threadKeysOf } from "./email.ts"

describe("email helpers", () => {
  it("parses From with and without a name", () => {
    expect(parseFrom('"Omar A." <OMAR@X.test>')).toEqual({ address: "omar@x.test", name: "Omar A." })
    expect(parseFrom("omar@x.test")).toEqual({ address: "omar@x.test", name: "omar@x.test" })
    expect(parseFrom("omar@x.test", "Omar")).toEqual({ address: "omar@x.test", name: "Omar" })
    // Only one plain address may become a reply's `to`: lists, header tricks and junk are refused.
    for (const bad of [
      "a@x.test, b@y.test",
      "omar@x.test\r\nBcc: c@z.test",
      "Omar <a@x.test>, <b@y.test>",
      "not an email",
      "a@localhost",
      "a@@x.test",
      "a b@x.test",
    ])
      expect(parseFrom(bad)).toBeNull()
  })

  it("one subject whatever the reply prefixes", () => {
    expect(normalizeSubject("Re: Fwd: RE: Hello")).toBe("hello")
    expect(normalizeSubject("Re[2]: AW: Hello")).toBe("hello")
    expect(bareId(" <a@b> ")).toBe("a@b")
  })

  it("thread keys: In-Reply-To first, sender and subject next, the email's own id from then on", () => {
    expect(
      threadKeysOf(
        { from: "a@b.co", subject: "Re: Hi", text: "x", messageId: "<m2@b.co>", inReplyTo: "<m1@b.co>" },
        "a@b.co",
      ),
    ).toEqual({ replyToKeys: ["mid:m1@b.co"], threadKey: "subject:a@b.co:hi", aliasKeys: ["mid:m2@b.co"] })
  })
})
