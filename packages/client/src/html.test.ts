import type { Message } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { HTML_CSP, htmlHeight, messageText, pageLoadGuard, sandboxedHtml } from "./html.ts"

const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${HTML_CSP}">`
const PREFIX = `<!doctype html><html style="color-scheme:light"><head>${CSP_META}`

describe("sandboxedHtml", () => {
  it("opens with our doctype and the CSP meta, before anything of the Bot's", () => {
    const out = sandboxedHtml("<!DOCTYPE html><html><head><script>steal()</script></head></html>", "light")
    assert.isTrue(out.startsWith(PREFIX))
    assert.isTrue(out.indexOf(CSP_META) < out.indexOf("steal()"))
  })

  it("the CSP blocks network calls, forms, frames and <base>", () => {
    for (const d of [
      "default-src 'none'",
      "connect-src 'none'",
      "form-action 'none'",
      "frame-src 'none'",
      "base-uri 'none'",
    ])
      assert.include(HTML_CSP, d)
  })

  it("drops the Bot's leading doctype, after a BOM, spaces and comments", () => {
    const out = sandboxedHtml("\uFEFF  <!-- made by a bot -->\n<!doctype html><p>hi</p>", "light")
    assert.strictEqual(out.match(/<!doctype/gi)?.length, 1)
    assert.isTrue(out.endsWith("<p>hi</p>"))
  })

  it("keeps the Bot's own CSP meta after ours: it can only tighten", () => {
    const own = `<meta http-equiv="Content-Security-Policy" content="default-src *">`
    const out = sandboxedHtml(`<html><head>${own}</head><body>x</body></html>`, "light")
    assert.isTrue(out.startsWith(PREFIX))
    assert.isTrue(out.indexOf(own) > out.indexOf(CSP_META))
  })

  it("a fragment with no <html> or <head> still gets the prefix", () => {
    assert.isTrue(sandboxedHtml("<h1>Report</h1>", "light").startsWith(PREFIX))
  })

  it("a doctype later in the document is left alone (the parser ignores it)", () => {
    const out = sandboxedHtml("<p>a</p><!doctype html>", "light")
    assert.isTrue(out.endsWith("<p>a</p><!doctype html>"))
  })

  it("a theme that is not light or dark can't break out of the attribute", () => {
    assert.include(sandboxedHtml("x", "dark"), `style="color-scheme:dark"`)
    assert.include(sandboxedHtml("x", `"><script>x</script>` as never), `style="color-scheme:light"`)
  })

  it("posts the height to the parent in an iframe, through the bridge as JSON in a React Native WebView", () => {
    const iframe = sandboxedHtml("x", "light")
    assert.include(iframe, `parent.postMessage(m,"*")`)
    assert.notInclude(iframe, "ReactNativeWebView")
    const webview = sandboxedHtml("<p>x</p>", "light", "webview")
    assert.isTrue(webview.startsWith(PREFIX))
    assert.include(webview, "window.ReactNativeWebView.postMessage(JSON.stringify(m))")
    assert.notInclude(webview, "parent.postMessage")
    assert.isTrue(webview.indexOf("ReactNativeWebView") < webview.indexOf("<p>x</p>"))
  })
})

describe("htmlHeight", () => {
  it("takes the height message, clamped to 80..2000", () => {
    assert.strictEqual(htmlHeight({ type: "nawah:html-height", height: 512.4 }), 512)
    assert.strictEqual(htmlHeight({ type: "nawah:html-height", height: 3 }), 80)
    assert.strictEqual(htmlHeight({ type: "nawah:html-height", height: 1e9 }), 2000)
  })

  it("ignores every other message", () => {
    for (const data of [
      null,
      "nawah:html-height",
      { type: "other", height: 400 },
      { type: "nawah:html-height" },
      { type: "nawah:html-height", height: "400" },
      { type: "nawah:html-height", height: Number.NaN },
      { type: "nawah:html-height", height: Infinity },
    ])
      assert.isNull(htmlHeight(data))
  })
})

describe("messageText", () => {
  it("a page shows its title, never its HTML", () => {
    const m = { kind: "bot-html", body: "<h1>secret</h1>", ref: "Sales report" } as Message
    assert.strictEqual(messageText(m), "📄 Sales report")
  })
  it("other messages show their body", () => {
    assert.strictEqual(messageText({ kind: "text", body: "hi", ref: null } as Message), "hi")
  })
})

describe("pageLoadGuard", () => {
  it("keeps our page, restores it once after it leaves, then empties the frame", () => {
    const next = pageLoadGuard()
    assert.deepStrictEqual([next(), next(), next(), next(), next()], ["keep", "restore", "keep", "empty", "empty"])
  })
})
