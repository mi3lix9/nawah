import { expect, test } from "one/test"
import { GENERIC_CARD, hasOwnCard, withCard } from "../src/app/shareCard.ts"

const page = `<!doctype html><html><head><meta charset="utf-8"><title>Nawah</title></head><body></body></html>`

test("a channel's card replaces the title and escapes what its admins wrote", () => {
  const html = withCard(
    page,
    {
      title: `Tom & "Jerry"`,
      description: "<b>cats</b>",
      image: "https://srv.example/api/og/photo?path=%2Fch%2Fx&v=1",
    },
    "https://app.example/ch/x",
    "https://app.example",
  )
  expect(html.includes("<title>Tom &amp; &quot;Jerry&quot; · Nawah</title>")).toBe(true)
  expect(html.match(/<title>/g)?.length).toBe(1)
  expect(html.includes(`<meta property="og:description" content="&lt;b&gt;cats&lt;/b&gt;">`)).toBe(true)
  expect(
    html.includes(`<meta property="og:image" content="https://srv.example/api/og/photo?path=%2Fch%2Fx&amp;v=1">`),
  ).toBe(true)
  expect(html.indexOf("og:title") < html.indexOf("</head>")).toBe(true)
})

test("any other page gets Nawah's card with its icon", () => {
  const html = withCard(page, GENERIC_CARD, "https://app.example/c/1", "https://app.example")
  expect(html.includes("<title>Nawah</title>")).toBe(true)
  expect(html.includes(`<meta property="og:image" content="https://app.example/app-icon.png">`)).toBe(true)
  expect(withCard("no head", GENERIC_CARD, "x", "y")).toBe("no head")
})

test("only channels and invite links ask the server for a card", () => {
  expect(hasOwnCard("/ch/ch_1")).toBe(true)
  expect(hasOwnCard("/join/abc/")).toBe(true)
  expect(hasOwnCard("/cj/abc")).toBe(true)
  expect(hasOwnCard("/c/c_1")).toBe(false)
  expect(hasOwnCard("/ch/ch_1/more")).toBe(false)
})
