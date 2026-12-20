import { describe, expect, it } from "vitest"
import { decodePage, parsePageTags } from "./og.ts"

const page = new URL("https://www.example.com/a/b")

describe("parsePageTags", () => {
  it("prefers Open Graph, resolves the image and decodes entities", () => {
    const html = `<!doctype html><html><head>
      <title>Plain title</title>
      <meta property="og:title" content="Tom &amp; Jerry &#8212; &#x41;">
      <meta content='A   story
        about cats' property='og:description'>
      <meta property="og:image" content="/img/cover.png">
      <meta property="og:site_name" content="Example">
    </head><body><meta property="og:title" content="not the head"></body></html>`
    expect(parsePageTags(html, page)).toEqual({
      siteName: "Example",
      title: "Tom & Jerry — A",
      description: "A story about cats",
      image: "https://www.example.com/img/cover.png",
    })
  })

  it("falls back to Twitter tags, then <title> and the host", () => {
    const html = `<head><title> Hello  </title><meta name="twitter:description" content="tw">
      <meta name="twitter:image" content="http://cdn.example.com/x.jpg"><!-- <meta property="og:title" content="hidden"> --></head>`
    expect(parsePageTags(html, page)).toEqual({
      siteName: "example.com",
      title: "Hello",
      description: "tw",
      image: "https://cdn.example.com/x.jpg",
    })
  })

  it("has nothing to show for a page without tags, and refuses odd image schemes", () => {
    const tags = parsePageTags(`<head><meta property="og:image" content="javascript:alert(1)"></head>`, page)
    expect(tags).toEqual({ siteName: "example.com", title: null, description: null, image: null })
  })

  it("cuts long text", () => {
    const tags = parsePageTags(`<meta name="description" content="${"x".repeat(400)}">`, page)
    expect(tags.description).toHaveLength(300)
    expect(tags.description!.endsWith("…")).toBe(true)
  })
})

describe("decodePage", () => {
  it("reads the charset from the header, else the page, else UTF-8", () => {
    const latin = new Uint8Array([0x63, 0x61, 0x66, 0xe9])
    expect(decodePage(latin, "text/html; charset=ISO-8859-1")).toBe("café")
    expect(decodePage(new TextEncoder().encode("café"), null)).toBe("café")
    expect(decodePage(new TextEncoder().encode("x"), "text/html; charset=nonsense")).toBe("x")
  })
})
