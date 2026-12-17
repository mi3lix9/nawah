import { assert, describe, it } from "@effect/vitest"
import { serverUrl } from "./serverUrl.ts"

describe("serverUrl (SPEC §10.1)", () => {
  it("is the page's own origin in a browser", () => {
    assert.strictEqual(
      serverUrl({ env: undefined, origin: "https://nawah.example", t3: false }),
      "https://nawah.example",
    )
  })
  it("is the local server inside T3 desktop", () => {
    assert.strictEqual(serverUrl({ env: undefined, origin: "t3code://app", t3: true }), "http://localhost:4410")
  })
  it("VITE_NAWAH_URL wins in both", () => {
    assert.strictEqual(serverUrl({ env: "http://x:1", origin: "https://nawah.example", t3: false }), "http://x:1")
    assert.strictEqual(serverUrl({ env: "http://x:1", origin: "t3code://app", t3: true }), "http://x:1")
  })
})

describe("serverUrl with a broken VITE_NAWAH_URL", () => {
  const web = { origin: "https://web.example", t3: false }
  it('"https://" (an unresolved Railway domain) falls back to the origin', () => {
    assert.strictEqual(serverUrl({ env: "https://", ...web }), "https://web.example")
  })
  it('"" falls back to the origin', () => {
    assert.strictEqual(serverUrl({ env: "", ...web }), "https://web.example")
  })
  it("drops a trailing slash", () => {
    assert.strictEqual(serverUrl({ env: "https://srv.example.com/", ...web }), "https://srv.example.com")
  })
  it("inside T3 desktop a bad value falls back to the local server", () => {
    assert.strictEqual(serverUrl({ env: "https://", origin: "t3code://app", t3: true }), "http://localhost:4410")
  })
})
