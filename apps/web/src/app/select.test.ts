import type { Message } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { runningTurn } from "./select.ts"

const reply = (over: Partial<Message>): Message =>
  ({ id: "m1", authorId: "b1", kind: "bot-reply", streaming: true, botTurnId: "t1", ...over }) as Message

describe("runningTurn (D13)", () => {
  it("is the Bot's streaming reply with a turn to stop", () => {
    assert.strictEqual(runningTurn([reply({})], "b1")?.botTurnId, "t1")
  })
  it("a streaming reply without a turn id has nothing to stop", () => {
    assert.isNull(runningTurn([reply({ botTurnId: null })], "b1"))
  })
})
