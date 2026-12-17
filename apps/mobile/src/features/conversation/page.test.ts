import { assert, describe, it } from "@effect/vitest"
import { pageMessage, pageNavigation } from "./page.ts"

describe("pageNavigation", () => {
  it("allows only the first load, of our page at about:blank", () => {
    const allow = pageNavigation()
    assert.isTrue(allow("about:blank"))
    assert.isFalse(allow("about:blank"))
  })

  it("denies every URL the page navigates to afterwards", () => {
    for (const url of [
      "https://example.com",
      "http://example.com",
      "javascript:alert(1)",
      "data:text/html,<script>x</script>",
      "file:///etc/hosts",
      "intent://scan/#Intent;scheme=zxing;end",
      "about:blank",
    ]) {
      const allow = pageNavigation()
      allow("about:blank")
      assert.isFalse(allow(url), url)
    }
  })

  it("denies a first load that is not our page", () => {
    for (const url of ["https://example.com", "about:blank#x", "file:///sdcard/a.html"])
      assert.isFalse(pageNavigation()(url), url)
  })
})

describe("pageMessage", () => {
  it("takes a height message, clamped, and the leave message", () => {
    assert.deepStrictEqual(pageMessage(JSON.stringify({ type: "nawah:html-height", height: 512.4 })), {
      type: "height",
      height: 512,
    })
    assert.deepStrictEqual(pageMessage(JSON.stringify({ type: "nawah:html-height", height: 1e9 })), {
      type: "height",
      height: 2000,
    })
    assert.deepStrictEqual(pageMessage(JSON.stringify({ type: "nawah:html-leave", token: "" })), {
      type: "leave",
      token: "",
    })
  })

  it("ignores anything else", () => {
    for (const data of [
      "",
      "not json",
      "512",
      "null",
      JSON.stringify({ type: "other", height: 400 }),
      JSON.stringify({ type: "nawah:html-height", height: "400" }),
    ])
      assert.isNull(pageMessage(data), data)
  })
})
