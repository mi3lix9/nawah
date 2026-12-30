import { OPEN_RULES } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { afterEach, vi } from "vitest"
import { normalizeServerUrl, probeServer } from "./probe.ts"

const stubFetch = (f: (url: string, init?: RequestInit) => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(f))
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))

afterEach(() => vi.unstubAllGlobals())

describe("normalizeServerUrl", () => {
  const cases: Array<[string, string | null]> = [
    ["example.com", "https://example.com"],
    ["  http://localhost:4410/ ", "http://localhost:4410"],
    ["https://x.io/nawah/?a=1#b", "https://x.io/nawah"],
    ["ftp://x", null],
    ["", null],
    ["not a url", null],
    ["https://Work.Example.com/", "https://work.example.com"],
    ["HTTP://10.0.2.2:4410", "http://10.0.2.2:4410"],
    ["https://x.io/Team/", "https://x.io/Team"],
    ["https://", null],
    ["https://bücher.de", "https://bücher.de"],
    ["https://Bücher.DE/", "https://bücher.de"],
    ["my_host.local:4410", "https://my_host.local:4410"],
    ["https://user:pw@x.io", null],
    ["https://user@x.io", null],
    ["https://x .io", null],
    ["javascript:alert(1)", null],
  ]
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} -> ${expected}`, () => assert.strictEqual(normalizeServerUrl(input), expected))
  }

  it("does not need URL (React Native's has no URL.parse and keeps the host's case)", () => {
    vi.stubGlobal("URL", undefined)
    assert.strictEqual(normalizeServerUrl("https://Work.Example.com/"), "https://work.example.com")
  })
})

describe("probeServer", () => {
  it.effect("returns the normalized url and the info", () =>
    Effect.gen(function* () {
      let asked = ""
      stubFetch((url) => ((asked = url), json({ app: "nawah", name: "Acme" })))
      const r = yield* probeServer("x.io/nawah/")
      // An older server sends no rules: it reads as an open one.
      assert.deepStrictEqual(r, {
        url: "https://x.io/nawah",
        info: { app: "nawah", name: "Acme", rules: OPEN_RULES, needsSetup: false, accountDeletion: false },
      })
      assert.strictEqual(asked, "https://x.io/nawah/api/info")
    }),
  )

  it.effect("garbage is InvalidServerUrl and nothing is fetched", () =>
    Effect.gen(function* () {
      stubFetch(() => json({}))
      const e = yield* probeServer("ftp://x").pipe(Effect.flip)
      assert.strictEqual(e._tag, "InvalidServerUrl")
      assert.isAbove(e.message.length, 0)
      assert.strictEqual(vi.mocked(fetch).mock.calls.length, 0)
    }),
  )

  it.effect("a network error is ServerUnreachable", () =>
    Effect.gen(function* () {
      stubFetch(() => Promise.reject(new TypeError("fetch failed")))
      assert.strictEqual((yield* probeServer("x.io").pipe(Effect.flip))._tag, "ServerUnreachable")
    }),
  )

  it.effect("no answer in 5 seconds is ServerUnreachable", () =>
    Effect.gen(function* () {
      stubFetch(() => new Promise<Response>(() => {}))
      const fiber = yield* Effect.forkChild(probeServer("https://x.io").pipe(Effect.flip))
      yield* TestClock.adjust("5 seconds")
      assert.strictEqual((yield* Fiber.join(fiber))._tag, "ServerUnreachable")
    }),
  )

  it.effect("no scheme typed and https unreachable: tries http once", () =>
    Effect.gen(function* () {
      const asked: Array<string> = []
      stubFetch((url) => {
        asked.push(url)
        return url.startsWith("https:")
          ? Promise.reject(new TypeError("fetch failed"))
          : json({ app: "nawah", name: null })
      })
      const r = yield* probeServer("10.0.2.2:4450")
      assert.strictEqual(r.url, "http://10.0.2.2:4450")
      assert.deepStrictEqual(asked, ["https://10.0.2.2:4450/api/info", "http://10.0.2.2:4450/api/info"])
    }),
  )

  it.effect("both unreachable: the https attempt's words", () =>
    Effect.gen(function* () {
      stubFetch(() => Promise.reject(new TypeError("fetch failed")))
      const e = yield* probeServer("10.0.2.2:4450").pipe(Effect.flip)
      assert.strictEqual(e._tag, "ServerUnreachable")
      assert.include(e.message, "https://10.0.2.2:4450")
    }),
  )

  it.effect("a typed https:// is never retried over http", () =>
    Effect.gen(function* () {
      stubFetch(() => Promise.reject(new TypeError("fetch failed")))
      yield* probeServer("https://x.io").pipe(Effect.flip)
      assert.strictEqual(vi.mocked(fetch).mock.calls.length, 1)
    }),
  )

  const notNawah: Array<[string, () => Promise<Response>]> = [
    ["a non-2xx answer", () => json({ app: "nawah", name: null }, 404)],
    ["a body that isn't JSON", () => Promise.resolve(new Response("<html>", { status: 200 }))],
    ["JSON that isn't Nawah's", () => json({ app: "other", name: null })],
  ]
  for (const [label, f] of notNawah) {
    it.effect(`${label} is NotANawahServer`, () =>
      Effect.gen(function* () {
        stubFetch(f)
        const e = yield* probeServer("x.io").pipe(Effect.flip)
        assert.strictEqual(e._tag, "NotANawahServer")
        assert.isAbove(e.message.length, 0)
      }),
    )
  }
})
