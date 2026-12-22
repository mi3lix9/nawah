import { afterEach, assert, describe, it, vi } from "@effect/vitest"
import type { Message } from "@nawah/contracts"
import { HTML_CSP, sandboxedHtml } from "./html.ts"
import { buildPage, imageDataUri, MAX_PAGE_CHARS, readyPage, withPageImages } from "./pageImages.ts"

const A = "https://a.example/a.jpg"
const uris = (o: Record<string, string>) => new Map(Object.entries(o))

let n = 0
const page = (body: string, urls: ReadonlyArray<string> | null) =>
  ({
    id: `m_${++n}`,
    body,
    pageImages: urls && urls.map((url, i) => ({ url, media: { id: `md_${n}_${i}` } })),
  }) as unknown as Pick<Message, "id" | "body" | "pageImages">

/** Answers media requests: by default a 3-byte png for every id. */
const serve = (answer: (url: string) => Response | Promise<Response> = () => png()) => {
  const seen: Array<string> = []
  vi.stubGlobal("fetch", (url: string) => {
    seen.push(url)
    return Promise.resolve(answer(url))
  })
  return seen
}
const png = (type = "image/png", status = 200) =>
  new Response(new Uint8Array([1, 2, 3]), { status, headers: { "content-type": type } })
const mediaUrl = (id: string) => Promise.resolve(`https://nawah.example/api/media/${id}?ticket=SECRET`)

afterEach(() => vi.unstubAllGlobals())

describe("withPageImages", () => {
  it("replaces an image wherever it is used, literally, and leaves links alone", () => {
    const out = withPageImages(
      `<img src="${A}"><a href="${A}">x</a><script>const c = ["${A}"]</script><style>p{background:url(${A})}</style>`,
      uris({ [A]: "data:image/png;base64,$&$1" }),
    )
    const d = "data:image/png;base64,$&$1"
    assert.strictEqual(
      out,
      `<img src="${d}"><a href="${A}">x</a><script>const c = ["${d}"]</script><style>p{background:url(${d})}</style>`,
    )
  })

  it("a URL that begins with another is its own image; entities and // match what the server fetched", () => {
    const out = withPageImages(
      `<img src="${A}?w=1&amp;h=2"><img src="${A}"><img src="//a.example/a.jpg"><img src="${A}?w=9">`,
      uris({ [A]: "data:short", [`${A}?w=1&h=2`]: "data:long" }),
    )
    assert.strictEqual(out, `<img src="data:long"><img src="data:short"><img src="data:short"><img src="${A}?w=9">`)
  })

  it("stops before the page gets too big for a phone", () => {
    const uri = `data:image/png;base64,${"A".repeat(3_000_000)}`
    const out = withPageImages(`<img src="${A}">`.repeat(50), uris({ [A]: uri }))
    assert.isBelow(out.length, MAX_PAGE_CHARS + 1)
    assert.strictEqual(out.split("data:image").length - 1, 3)
  })
})

describe("imageDataUri", () => {
  it("takes jpeg, png, webp and gif only, and never throws", async () => {
    serve((url) => {
      if (url === "down") throw new Error("offline")
      return url === "404" ? png("image/png", 404) : png(url)
    })
    assert.strictEqual(await imageDataUri("image/png"), "data:image/png;base64,AQID")
    assert.strictEqual(await imageDataUri("image/webp; x=1"), "data:image/webp;base64,AQID")
    for (const bad of ["image/svg+xml", "text/html", "application/octet-stream", "404", "down"])
      assert.isNull(await imageDataUri(bad))
  })

  it("gives up on a download that hangs", async () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}))
    assert.isNull(await imageDataUri("https://x.example", 10))
  })
})

describe("buildPage", () => {
  it("puts the images in, and nothing of the ticket or the server", async () => {
    const seen = serve()
    const m = page(`<img src="${A}">`, [A])
    assert.isNull(readyPage(m))
    const html = sandboxedHtml(await buildPage(m, mediaUrl), "light")
    assert.include(seen[0]!, "ticket=SECRET")
    assert.include(html, `<img src="data:image/png;base64,AQID">`)
    for (const secret of ["SECRET", "ticket", "nawah.example", "/api/media"]) assert.notInclude(html, secret)
    // Still no remote images for the page itself.
    assert.include(HTML_CSP, "; img-src data: blob:; ")
  })

  it("downloads once for every frame of a page, and shows it at once from then on", async () => {
    const seen = serve()
    const m = page(`<img src="${A}">`, [A])
    const [one, two] = await Promise.all([buildPage(m, mediaUrl), buildPage(m, mediaUrl)])
    assert.strictEqual(one, two)
    assert.strictEqual(readyPage({ ...m, pageImages: [...m.pageImages!] }), one)
    await buildPage(m, mediaUrl)
    assert.strictEqual(seen.length, 1)
  })

  it("an image that fails stays as it was, and is tried again the next time", async () => {
    const B = "https://a.example/b.jpg"
    const m = page(`<img src="${A}"><img src="${B}">`, [A, B])
    serve((url) => (url.includes("_1?") ? png("image/png", 404) : png()))
    assert.strictEqual(await buildPage(m, mediaUrl), `<img src="data:image/png;base64,AQID"><img src="${B}">`)
    assert.isNull(readyPage(m))
    serve()
    assert.notInclude(await buildPage(m, mediaUrl), "https:")
    const noTicket = page(`<img src="${A}">`, [A])
    assert.strictEqual(await buildPage(noTicket, () => Promise.reject(new Error("offline"))), noTicket.body)
  })

  it("a page without images is ready at once; one whose images are still being fetched isn't", () => {
    assert.strictEqual(readyPage(page("<p>x</p>", [])), "<p>x</p>")
    assert.isNull(readyPage(page("<p>x</p>", null)))
  })
})
