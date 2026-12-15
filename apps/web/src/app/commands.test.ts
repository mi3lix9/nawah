import { Forbidden } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Logger } from "effect"
import { NawahClient, type NawahClientShape } from "../client/NawahClient.ts"
import * as C from "./commands.ts"
import { Message } from "./messages.ts"

/** A client whose calls are answered by `answer`, recording every tag called. */
const clientWith = (answer: (tag: string) => Effect.Effect<unknown, Forbidden>) => {
  const calls: Array<string> = []
  const client = {
    ...NawahClient.defaultValue(),
    call: ((tag: string) => {
      calls.push(tag)
      return answer(tag)
    }) as unknown as NawahClientShape["call"],
  } satisfies NawahClientShape
  return { calls, client }
}

describe("MarkInboxRead (D10)", () => {
  it.effect("a failed markRead is shown, not swallowed", () =>
    Effect.gen(function* () {
      const { client } = clientWith((tag) =>
        tag === "inbox.markRead" ? Effect.fail(new Forbidden({ message: "Not yours" })) : Effect.succeed([]),
      )
      const result = yield* C.MarkInboxRead.make({ ids: ["i1"] }).effect.pipe(
        Effect.provideService(NawahClient, client),
      )
      assert.deepStrictEqual(result, Message.Failed({ reason: "Not yours" }))
    }),
  )
})

describe("a defect in a call (QA: a 20,000-character edit blanked the page)", () => {
  const dying = clientWith(() => Effect.die(new Error("payload encode failed"))).client

  it.effect("orFailed turns it into a Failed toast and keeps the busy key", () =>
    Effect.gen(function* () {
      const result = yield* C.Decide.make({ approvalId: "a1", decision: "allow-once" }).effect.pipe(
        Effect.provideService(NawahClient, dying),
      )
      assert.deepStrictEqual(result, Message.Failed({ reason: "Something went wrong", busy: "decide:a1" }))
    }),
  )

  it.effect("logs the defect before it becomes a toast", () =>
    Effect.gen(function* () {
      const logged: Array<string> = []
      const capture = Logger.make((o) => logged.push(`${o.logLevel} ${String(o.cause)}`))
      yield* C.Decide.make({ approvalId: "a1", decision: "allow-once" }).effect.pipe(
        Effect.provideService(NawahClient, dying),
        Effect.provide(Logger.layer([capture])),
      )
      assert.isTrue(
        logged.some((l) => l.startsWith("Error") && l.includes("payload encode failed")),
        logged.join("\n"),
      )
    }),
  )
})
