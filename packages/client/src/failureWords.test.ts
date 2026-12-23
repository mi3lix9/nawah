import { assert, describe, it } from "@effect/vitest"
import { FAILURES, Invalid, known } from "@nawah/contracts"
import { parityIssues, setLocale } from "@nawah/ui/i18n"
import { Schema } from "effect"
import { afterEach } from "vitest"
import { failureAr } from "./failureWords.ts"
import { describeFailure } from "./NawahClient.ts"

describe("the server's known failures", () => {
  afterEach(() => setLocale("en"))
  it("every one is translated", () => assert.deepStrictEqual(parityIssues(FAILURES, failureAr), []))
  it("are said in the app's language; others stay as the server wrote them", () => {
    setLocale("ar")
    assert.strictEqual(describeFailure(new Invalid(known("computer-offline"))), "حاسوبك غير متصل")
    assert.strictEqual(describeFailure(new Invalid({ message: "Too long" })), "Too long")
    assert.strictEqual(describeFailure(new Invalid({ message: "New one", code: "from-tomorrow" })), "New one")
    assert.strictEqual(describeFailure(new Invalid({ message: "Odd", code: "toString" })), "Odd")
    setLocale("en")
    assert.strictEqual(describeFailure(new Invalid(known("computer-offline"))), "Your computer is offline")
  })
  it("older servers and older apps still read them", () => {
    const decode = Schema.decodeUnknownSync(Schema.toCodecJson(Invalid))
    assert.isUndefined(decode({ _tag: "Invalid", message: "x" }).code)
    const old = Schema.Struct({ _tag: Schema.Literal("Invalid"), message: Schema.String })
    const wire = Schema.encodeSync(Schema.toCodecJson(Invalid))(new Invalid(known("computer-offline")))
    assert.deepStrictEqual(Schema.decodeUnknownSync(old)(wire), {
      _tag: "Invalid",
      message: "Your computer is offline",
    })
  })
})
