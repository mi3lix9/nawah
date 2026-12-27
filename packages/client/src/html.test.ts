import type { Message } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { HTML_CSP, htmlMessage, messageLine, messageText, pageLeaveGuard, sandboxedHtml } from "./html.ts"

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
      "img-src data: blob:;",
    ])
      assert.include(HTML_CSP, d)
    // No remote images: an image URL would carry what the page collected out to anyone.
    assert.notMatch(HTML_CSP, /img-src[^;]*https/)
  })

  it("strips the doctype in linear time, whatever the comments before it", () => {
    const comments = "<!---->".repeat(70_000)
    const t0 = performance.now()
    const out = sandboxedHtml(`${comments}<p>x</p>`, "light")
    assert.isBelow(performance.now() - t0, 200)
    assert.isTrue(out.endsWith(`${comments}<p>x</p>`))
    assert.isTrue(sandboxedHtml(`${comments}<!doctype html><p>y</p>`, "light").endsWith("<p>y</p>"))
  })

  it("an unclosed comment or doctype leaves the source as it is", () => {
    assert.isTrue(sandboxedHtml("<!-- open <p>x</p>", "light").endsWith("<!-- open <p>x</p>"))
    assert.isTrue(sandboxedHtml("<!doctype html", "light").endsWith("<!doctype html"))
  })

  it("reports the page leaving, from a pagehide hook set before the Bot's code", () => {
    const out = sandboxedHtml("<script>location='https://evil.example'</script>", "light")
    assert.isTrue(out.indexOf(`addEventListener("pagehide"`) < out.indexOf("evil.example"))
    assert.include(out, `type:"nawah:html-leave"`)
  })

  it("puts the leave token in the host script, escaped so it can't close the script", () => {
    assert.include(sandboxedHtml("x", "light", "iframe", "abc"), `token:"abc"`)
    const out = sandboxedHtml("x", "light", "iframe", "</script><script>evil()")
    assert.notInclude(out, "</script><script>evil()")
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
    assert.include(iframe, `P.postMessage(m,"*")`)
    assert.notInclude(iframe, "ReactNativeWebView")
    const webview = sandboxedHtml("<p>x</p>", "light", "webview")
    assert.isTrue(webview.startsWith(PREFIX))
    assert.include(webview, "B=window.ReactNativeWebView,post=m=>B.postMessage(JSON.stringify(m))")
    assert.notInclude(webview, "P.postMessage")
    assert.isTrue(webview.indexOf("ReactNativeWebView") < webview.indexOf("<p>x</p>"))
  })
})

describe("htmlMessage", () => {
  it("takes the height message, clamped to 80..2000", () => {
    const h = (height: number) => htmlMessage({ type: "nawah:html-height", height })
    assert.deepStrictEqual(h(512.4), { type: "height", height: 512 })
    assert.deepStrictEqual(h(3), { type: "height", height: 80 })
    assert.deepStrictEqual(h(1e9), { type: "height", height: 2000 })
  })

  it("takes the leave message with its token", () => {
    assert.deepStrictEqual(htmlMessage({ type: "nawah:html-leave", token: "t1" }), { type: "leave", token: "t1" })
    assert.isNull(htmlMessage({ type: "nawah:html-leave" }))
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
      assert.isNull(htmlMessage(data))
  })
})

describe("messageLine", () => {
  it("leaves out the marks of bold, italics and code", () => {
    assert.strictEqual(messageLine({ kind: "text", body: "**v0.3** is `out`", ref: null } as Message), "v0.3 is out")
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

describe("pageLeaveGuard", () => {
  it("restores a page the first time it leaves, then empties it for good", () => {
    const next = pageLeaveGuard()
    assert.deepStrictEqual([next(), next(), next()], ["restore", "empty", "empty"])
  })
})
