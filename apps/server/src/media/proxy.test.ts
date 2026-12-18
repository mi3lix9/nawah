import { it } from "@effect/vitest"
import { Effect, Fiber, Layer } from "effect"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { fetchImage, MAX_REMOTE_BYTES, remoteName } from "./proxy.ts"
import { Remote, RemoteError, type RemoteResponse } from "./Remote.ts"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const ok = (body: Uint8Array = PNG): RemoteResponse => ({ status: 200, location: null, contentType: "image/png", body })
const redirect = (location: string): RemoteResponse => ({
  status: 302,
  location,
  contentType: null,
  body: new Uint8Array(),
})

/** A fake internet: `dns` maps host → addresses, `pages` maps URL → response; every request is recorded. */
const internet = (dns: Record<string, Array<string>>, pages: Record<string, RemoteResponse | "hang" | "break">) => {
  const requests: Array<{ url: string; ip: string }> = []
  const layer = Layer.succeed(
    Remote,
    Remote.of({
      resolve: (host) =>
        dns[host] ? Effect.succeed(dns[host]!) : Effect.fail(new RemoteError({ reason: "the host does not resolve" })),
      get: ({ url, ip }) => {
        requests.push({ url: url.href, ip })
        const page = pages[url.href]
        if (page === "hang") return Effect.never
        if (page === "break" || !page) return Effect.fail(new RemoteError({ reason: "could not connect" }))
        return Effect.succeed(page)
      },
    }),
  )
  return { layer, requests }
}

const refused = (url: string, net: ReturnType<typeof internet>) =>
  Effect.flip(fetchImage(url).pipe(Effect.provide(net.layer))).pipe(
    Effect.map((e) => {
      expect(e._tag).toBe("Invalid")
      expect(e.message).toContain(url)
      return e.message
    }),
  )

const PUBLIC = { "img.example": ["93.184.216.34"] }

it.effect("fetches an image over https from the address it checked, and says what it is", () =>
  Effect.gen(function* () {
    const net = internet({ "img.example": ["93.184.216.34", "2606:2800::1"] }, { "https://img.example/a.png": ok() })
    const got = yield* fetchImage("https://img.example/a.png").pipe(Effect.provide(net.layer))
    expect(got).toEqual({ bytes: PNG, contentType: "image/png" })
    // The connection goes to the first checked address, never to a name that DNS could answer differently next time.
    expect(net.requests).toEqual([{ url: "https://img.example/a.png", ip: "93.184.216.34" }])
  }),
)

it.effect("refuses http, credentials, and hosts that don't resolve", () =>
  Effect.gen(function* () {
    const net = internet(PUBLIC, {})
    yield* refused("http://img.example/a.png", net)
    yield* refused("https://user:pw@img.example/a.png", net)
    yield* refused("https://nowhere.example/a.png", net)
    yield* refused("not a url", net)
    expect(net.requests).toEqual([])
  }),
)

it.effect("refuses a host with any private answer, and private IP literals, before connecting", () =>
  Effect.gen(function* () {
    const net = internet(
      { "internal.example": ["10.0.0.5"], "mixed.example": ["93.184.216.34", "127.0.0.1"], "v6.example": ["::1"] },
      {},
    )
    yield* refused("https://internal.example/a.png", net)
    yield* refused("https://mixed.example/a.png", net)
    yield* refused("https://v6.example/a.png", net)
    yield* refused("https://127.0.0.1/a.png", net)
    yield* refused("https://169.254.169.254/latest/meta-data", net)
    yield* refused("https://[::1]/a.png", net)
    yield* refused("https://[::ffff:7f00:1]/a.png", net)
    yield* refused("https://2130706433/a.png", net)
    expect(net.requests).toEqual([])
  }),
)

it.effect("follows up to 3 redirects, checking each hop", () =>
  Effect.gen(function* () {
    const pages = {
      "https://img.example/1": redirect("/2"),
      "https://img.example/2": redirect("https://img.example/3"),
      "https://img.example/3": redirect("https://img.example/4.png"),
      "https://img.example/4.png": ok(),
      "https://img.example/x1": redirect("/x2"),
      "https://img.example/x2": redirect("/x3"),
      "https://img.example/x3": redirect("/x4"),
      "https://img.example/x4": redirect("/x5.png"),
      "https://img.example/x5.png": ok(),
    }
    const net = internet(PUBLIC, pages)
    expect((yield* fetchImage("https://img.example/1").pipe(Effect.provide(net.layer))).contentType).toBe("image/png")
    yield* refused("https://img.example/x1", net)
  }),
)

it.effect("refuses a redirect to a private address, to http, or to a name that resolves privately", () =>
  Effect.gen(function* () {
    const net = internet(
      { ...PUBLIC, "evil.example": ["192.168.1.10"] },
      {
        "https://img.example/to-ip": redirect("https://127.0.0.1/a.png"),
        "https://img.example/to-name": redirect("https://evil.example/a.png"),
        "https://img.example/to-http": redirect("http://img.example/a.png"),
        "https://img.example/to-meta": redirect("https://169.254.169.254/latest"),
        "https://img.example/no-location": { status: 302, location: null, contentType: null, body: new Uint8Array() },
      },
    )
    for (const p of ["to-ip", "to-name", "to-http", "to-meta", "no-location"])
      yield* refused(`https://img.example/${p}`, net)
    // Only the first hop of each was requested.
    expect(net.requests.every((r) => r.url.startsWith("https://img.example/"))).toBe(true)
  }),
)

it.effect("gives up after 10 seconds", () =>
  Effect.gen(function* () {
    const net = internet(PUBLIC, { "https://img.example/slow.png": "hang" })
    const fiber = yield* Effect.forkChild(refused("https://img.example/slow.png", net))
    yield* TestClock.adjust("11 seconds")
    expect(yield* Fiber.join(fiber)).toContain("too long")
  }),
)

it.effect("refuses an image over 10 MB, a page that isn't an image, an error status, a broken connection", () =>
  Effect.gen(function* () {
    const net = internet(PUBLIC, {
      "https://img.example/big.png": ok(new Uint8Array(MAX_REMOTE_BYTES + 1).fill(1).map((_, i) => PNG[i] ?? 1)),
      "https://img.example/page": ok(new TextEncoder().encode("<html><script>alert(1)</script>")),
      "https://img.example/pic.svg": ok(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>")),
      "https://img.example/gone.png": { status: 404, location: null, contentType: "image/png", body: PNG },
      "https://img.example/broken.png": "break",
    })
    for (const p of ["big.png", "page", "pic.svg", "gone.png", "broken.png"])
      yield* refused(`https://img.example/${p}`, net)
    // Exactly 10 MB is fine.
    const edge = internet(PUBLIC, {
      "https://img.example/edge.png": ok(new Uint8Array(MAX_REMOTE_BYTES).map((_, i) => PNG[i] ?? 1)),
    })
    expect((yield* fetchImage("https://img.example/edge.png").pipe(Effect.provide(edge.layer))).bytes.length).toBe(
      MAX_REMOTE_BYTES,
    )
  }),
)

it.effect("the announced type must not matter: the bytes decide", () =>
  Effect.gen(function* () {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])
    const net = internet(PUBLIC, {
      "https://img.example/a": { status: 200, location: null, contentType: "text/html", body: jpeg },
    })
    expect((yield* fetchImage("https://img.example/a").pipe(Effect.provide(net.layer))).contentType).toBe("image/jpeg")
  }),
)

it("names a remote image by its URL's last segment, and never throws on a bad escape", () => {
  expect(remoteName("https://img.example/cats/t%C3%A9.png")).toBe("té.png")
  expect(remoteName("https://img.example/bad%FF.png")).toBe("bad%FF.png")
  expect(remoteName("https://img.example/")).toBe("image")
})
