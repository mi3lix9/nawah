import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Message } from "./message.ts"
import { findPageImages } from "./pageImages.ts"

const urls = (html: string) => findPageImages(html).map((i) => i.url)

describe("findPageImages", () => {
  it("finds each kind of image in HTML, in order, whatever the quotes and case", () => {
    expect(
      urls(`<IMG class=x SRC="https://a.example/1"><img src='https://a.example/2.jpg'/><img src=https://a.example/3.png>
        <img src=" https://a.example/4.png ">
        <video poster="https://a.example/5.webp" src="https://a.example/film.mp4"></video>
        <svg><image href="https://a.example/6.gif"/><image xlink:href="https://a.example/7.gif"/></svg>
        <div style="background:url('https://a.example/8.jpg'), url(https://a.example/9.jpg)"></div>`),
    ).toEqual(
      [1, "2.jpg", "3.png", "4.png", "5.webp", "6.gif", "7.gif", "8.jpg", "9.jpg"].map((n) => `https://a.example/${n}`),
    )
  })

  it("reads srcset: descriptors, commas inside a URL, no descriptor, data URIs", () => {
    expect(
      urls(`<img srcset="https://a.example/w_1,h_2/a.jpg 1x, https://a.example/b.jpg 2x,https://a.example/c.jpg 3x">
        <picture><source srcset="https://a.example/d.webp, https://a.example/e.webp 640w"></picture>
        <img srcset="data:image/png;base64,AAAA 1x, //a.example/f.png 2x">`),
    ).toEqual(["w_1,h_2/a.jpg", "b.jpg", "c.jpg", "d.webp", "e.webp", "f.png"].map((n) => `https://a.example/${n}`))
  })

  it("finds url() in CSS, not imports and fonts", () => {
    expect(
      urls(`<style>@import url("https://fonts.googleapis.com/css2?family=Inter");
        @font-face { src: url(https://a.example/f.woff2) format("woff2") }
        .a { background: URL( "https://a.example/a_(1).jpg" ) } .b { background: url(https://a.example/b) }
        .c { background: url(#grad) url(data:image/png;base64,AA) url(/local.png) }</style>
        <p style="background:url(&quot;https://a.example/c?x=1&amp;y=2&quot;),url(&quot;https://a.example/d&quot;)">`),
    ).toEqual([
      "https://a.example/a_(1).jpg",
      "https://a.example/b",
      "https://a.example/c?x=1&y=2",
      "https://a.example/d",
    ])
  })

  it("finds quoted image URLs in scripts: arrays, JSON, HTML in a string, templates only when whole", () => {
    expect(
      urls(`<script>const a = ["https://a.example/1.jpg", 'https://a.example/2.PNG?w=3', \`https://a.example/3.webp\`]
        el.innerHTML = "<img src=\\"https://a.example/4.gif\\"><i style='background:url(https://a.example/5.jpeg)'>"
        fetch("https://a.example/api"); open("https://a.example/page.html"); x = \`https://a.example/\${id}.jpg\`
        y = "https://a.example/half.jpg and more"</script>
        <script type="application/json">{"src":"https:\\/\\/a.example\\/6.jpg?a=1\\u0026b=2"}</script>`),
    ).toEqual(["1.jpg", "2.PNG?w=3", "3.webp", "4.gif", "5.jpeg", "6.jpg?a=1&b=2"].map((n) => `https://a.example/${n}`))
  })

  it("leaves out what isn't an image or isn't https", () => {
    expect(
      urls(`<script src="https://cdn.example/x.js"></script><link rel="stylesheet" href="https://cdn.example/x.css">
        <a href="https://a.example/big.jpg">big</a><iframe src="https://a.example/i.png"></iframe>
        <!-- <img src="https://a.example/commented.jpg"> -->
        <img src="http://a.example/1.jpg"><img src="/local.jpg"><img src="data:image/png;base64,AA"><img src="logo.png">
        <img src="https://a.example/logo.svg"><img src="{{cover}}"><img alt="https://a.example/alt.jpg">
        <img src="https://a.example/${"x".repeat(2001)}.jpg">`),
    ).toEqual([])
  })

  it("decodes entities, and says exactly where the raw text is", () => {
    const html = `<img src="https://a.example/a?x=1&amp;y=2&#38;z=3"><img src="//a.example/b.jpg">`
    const [a, b] = findPageImages(html)
    expect(a!.url).toBe("https://a.example/a?x=1&y=2&z=3")
    expect(html.slice(a!.start, a!.end)).toBe("https://a.example/a?x=1&amp;y=2&#38;z=3")
    expect(b!.url).toBe("https://a.example/b.jpg")
    expect(html.slice(b!.start, b!.end)).toBe("//a.example/b.jpg")
  })

  it("stays fast on hostile sources of the largest size", () => {
    const fill = (s: string) => s.repeat(Math.ceil(512_000 / s.length))
    for (const s of [
      "<",
      "<a",
      "<img ",
      "<!--",
      "<img src=",
      `<img src="`,
      "<style>",
      "<script>",
      `<img src="https://a.example/1.jpg">`,
    ])
      expect(timed(fill(s))).toBeLessThan(1500)
    for (const s of [
      "url(",
      "url(   ",
      "url(&quot;",
      "url(&quot;https://a&",
      "url('https://a",
      "@import url(",
      "&quot;",
    ]) {
      expect(timed(`<style>${fill(s)}`)).toBeLessThan(1500)
      expect(timed(`<p style="${fill(s)}">`)).toBeLessThan(1500)
    }
    for (const s of [`"https://`, `"https:\\/`, "(https://a", `"https://a\\u0026`])
      expect(timed(`<script>${fill(s)}`)).toBeLessThan(1500)
    expect(timed(`<script>"https:${fill("\\/")}`)).toBeLessThan(1500)
    expect(timed(`<img srcset="${fill("a, ")}">`)).toBeLessThan(1500)
    expect(timed(`<img srcset="${fill(",")}">`)).toBeLessThan(1500)
    expect(timed(`<img src="${fill("&#38;")}">`)).toBeLessThan(1500)
  })
})

const timed = (html: string) => {
  const t0 = performance.now()
  findPageImages(html)
  return performance.now() - t0
}

it("a message from a server without pageImages decodes, with none", () => {
  const old = {
    id: "m_1",
    conversationId: "c_1",
    seq: 1,
    authorId: "b_1",
    kind: "bot-html",
    body: "<p>hi</p>",
    threadRootId: null,
    alsoSentToRoom: false,
    replyTo: null,
    mentions: [],
    reactions: [],
    replyCount: 0,
    lastReplyAt: null,
    threadTitle: null,
    threadClosedAt: null,
    threadClosedBy: null,
    botTurnId: null,
    ref: "Page",
    streaming: false,
    editedAt: null,
    deletedAt: null,
    createdAt: 1,
  }
  expect(Schema.decodeUnknownSync(Message)(old).pageImages).toEqual([])
  expect(Schema.decodeUnknownSync(Message)({ ...old, pageImages: null }).pageImages).toBeNull()
})
