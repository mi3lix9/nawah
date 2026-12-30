import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { AgainstRules, ApiError, Conflict, FAILURES, Forbidden, Invalid, NotFound } from "./errors.ts"

const codec = Schema.toCodecJson(ApiError)
const wire = (e: ApiError) => Schema.encodeSync(codec)(e)
const read = (json: unknown) => Schema.decodeUnknownSync(codec)(json)

describe("AgainstRules", () => {
  it("comes back as itself, and every other error too", () => {
    const back = read(wire(new AgainstRules()))
    expect(back).toBeInstanceOf(AgainstRules)
    expect(back).toMatchObject({ _tag: "AgainstRules", message: FAILURES["against-rules"] })
    for (const e of [
      new Invalid({ message: "No" }),
      new Invalid({ message: "No", code: "from-tomorrow" }),
      new Forbidden({ message: "No" }),
      new Conflict({ message: "No" }),
      new NotFound({ what: "message", id: "m_1" }),
    ])
      expect(read(wire(e))).toEqual(e)
  })

  it("an app from before it reads an Invalid with the sentence", () => {
    const old = Schema.Union([
      Schema.Struct({ _tag: Schema.Literal("Forbidden"), message: Schema.String }),
      Schema.Struct({
        _tag: Schema.Literal("Invalid"),
        message: Schema.String,
        code: Schema.optionalKey(Schema.String),
      }),
    ])
    expect(Schema.decodeUnknownSync(old)(wire(new AgainstRules()))).toEqual({
      _tag: "Invalid",
      message: "This breaks the server's rules. Change it and try again.",
      code: "against-rules",
    })
  })
})
