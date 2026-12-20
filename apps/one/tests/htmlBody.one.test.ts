import { expect, test } from "one/test"
import { htmlOf } from "../src/app/htmlBody.ts"

const page = `<!doctype html><html><head><title>Nawah</title></head><body></body></html>`

const encoded = (format: string, encoding: string) =>
  new Response(new Response(page).body!.pipeThrough(new CompressionStream(format as CompressionFormat)), {
    headers: { "content-encoding": encoding },
  })

test("a page `one serve` sends precompressed is decoded before its card is added", async () => {
  expect(await htmlOf(encoded("brotli", "br"))).toBe(page)
  expect(await htmlOf(encoded("gzip", "gzip"))).toBe(page)
})

test("a plain page is read as is, and an encoding it can't read is left alone", async () => {
  expect(await htmlOf(new Response(page))).toBe(page)
  expect(await htmlOf(new Response("x", { headers: { "content-encoding": "compress" } }))).toBe(null)
})
