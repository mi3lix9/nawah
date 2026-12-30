import { UNKNOWN_SERVER } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { hostName, isBlocked, readBlocked, serverRefusal } from "./serverCheck.ts"

describe("blocked servers", () => {
  it("are read from the publisher's file; anything else is no list", () => {
    assert.deepStrictEqual(readBlocked('{"hosts":["Bad.Example","https://worse.example:8443/x"," "]}'), [
      "bad.example",
      "worse.example",
    ])
    assert.deepStrictEqual(readBlocked('{"hosts":[]}'), [])
    for (const text of ["", "<html>", "[]", '{"hosts":"bad.example"}', '{"hosts":[1]}'])
      assert.isNull(readBlocked(text), text)
  })
  it("match by name: any port and path, everything under it, never a lookalike", () => {
    const hosts = ["bad.example", "xn--bcher-kva.example", "10.0.0.5"]
    for (const url of [
      "https://bad.example",
      "https://BAD.example.:8443/chat",
      "http://bad.example",
      "https://chat.bad.example",
      "https://bücher.example",
      "http://10.0.0.5:4410",
    ])
      assert.isTrue(isBlocked(url, hosts), url)
    for (const url of ["https://notbad.example", "https://bad.example.org", "http://10.0.0.50", ""])
      assert.isFalse(isBlocked(url, hosts), url)
    assert.isFalse(isBlocked("https://good.example", []))
    assert.strictEqual(hostName("chat.example:4410/x"), "chat.example")
  })
})

describe("joining a server", () => {
  const url = "https://chat.example"
  const none = { blocked: [], requireSafety: false }
  it("is refused when it is blocked, whatever it says of itself", () => {
    const info = { ...UNKNOWN_SERVER, safety: true }
    assert.strictEqual(serverRefusal({ url, info }, { ...none, blocked: ["chat.example"] }), "blocked")
  })
  it("is refused without safety only once the build asks for it", () => {
    assert.isNull(serverRefusal({ url, info: UNKNOWN_SERVER }, none))
    assert.strictEqual(serverRefusal({ url, info: UNKNOWN_SERVER }, { ...none, requireSafety: true }), "unsafe")
    assert.isNull(serverRefusal({ url, info: { ...UNKNOWN_SERVER, safety: true } }, { ...none, requireSafety: true }))
  })
})
