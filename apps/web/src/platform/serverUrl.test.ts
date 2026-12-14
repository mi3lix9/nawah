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
