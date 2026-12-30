import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { ApiError, known } from "./errors.ts"
import { InboxItem } from "./inbox.ts"
import { BannedAnswer } from "./reports.ts"

describe("reports and servers or apps from before them", () => {
  it("an Inbox item without the keys decodes, as nothing about a report", () => {
    const item = Schema.decodeUnknownSync(InboxItem)({
      id: "i_1",
      personId: "p_1",
      kind: "mention",
      actorId: "p_2",
      conversationId: null,
      messageId: null,
      approvalId: null,
      groupId: null,
      preview: "hi",
      createdAt: 1,
      readAt: null,
    })
    assert.deepStrictEqual([item.notice, item.caseId], [null, null])
  })

  it("a refused sign-in without a ban, and one from an older server", () => {
    assert.isNull(Schema.decodeUnknownSync(BannedAnswer)({ error: "Forbidden", message: "No" }).ban)
  })

  it("a suspended person's refusal is one an older app can show", () => {
    const wire = { _tag: "Forbidden", ...known("suspended") }
    const read = Schema.decodeUnknownSync(ApiError)(wire)
    assert.strictEqual(read._tag, "Forbidden")
    assert.deepStrictEqual(Schema.encodeSync(ApiError)(read), wire as never)
  })
})
