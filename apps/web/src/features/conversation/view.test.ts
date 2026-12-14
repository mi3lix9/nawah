import { assert, describe, it } from "@effect/vitest"
import { segments } from "./view.ts"

describe("segments", () => {
  it("highlights only the mentions the server resolved (D15)", () => {
    assert.deepStrictEqual(segments("hi @nobody", []), [{ kind: "text", text: "hi @nobody" }])
    assert.deepStrictEqual(segments("hi @ali", [{ start: 3, end: 7 }]), [
      { kind: "text", text: "hi " },
      { kind: "mention", text: "@ali" },
    ])
  })

  it("markup stays text (D14)", () => {
    const body = `<img src=x onerror="alert(1)"><script>alert(2)</script>`
    assert.deepStrictEqual(segments(body, []), [{ kind: "text", text: body }])
  })

  it("never makes a javascript: or data: link (D14)", () => {
    for (const body of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<b>x</b>",
      "see javascript://x",
    ]) {
      assert.isFalse(
        segments(body, []).some((s) => s.kind === "link"),
        body,
      )
    }
    assert.deepStrictEqual(
      segments("go https://x.dev/a then", []).map((s) => s.kind),
      ["text", "link", "text"],
    )
  })
})
