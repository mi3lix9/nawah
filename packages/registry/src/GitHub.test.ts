import { describe, expect, it } from "@effect/vitest"
import { Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { fakeGitHub, type FakeRepository } from "./fakeGitHub.ts"
import { GitHub, RequestBudget } from "./GitHub.ts"

const repository = (id: number): FakeRepository => ({ id, name: `someone/bot-${id}`, files: {} })

/** Runs an effect while time passes, so waits and retries end. */
const passing = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(effect)
    for (let i = 0; i < 40; i++) yield* TestClock.adjust("10 seconds")
    return yield* Fiber.join(fiber)
  })

describe("GitHub.search", () => {
  it.effect("pages through the results", () => {
    const fake = fakeGitHub(Array.from({ length: 250 }, (_, i) => repository(i + 1)))
    return Effect.gen(function* () {
      const found = yield* (yield* GitHub).search("nawah-bot")
      expect([found.repositories.length, found.complete]).toEqual([250, true])
      expect(fake.requests).toHaveLength(3)
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect("splits by creation date past GitHub's 1,000 results", () => {
    const fake = fakeGitHub([])
    // 1,500 repositories, one a minute from noon on 1 January 2026.
    const start = Date.UTC(2026, 0, 1, 12)
    const all = Array.from({ length: 1500 }, (_, i) => ({ at: start + i * 60_000, id: i + 1 }))
    fake.intercept((url) => {
      const range = / created:(\S+)\.\.(\S+)/.exec(url.searchParams.get("q")!)
      const [from, to] = range === null ? [0, Infinity] : [Date.parse(range[1]!), Date.parse(range[2]!)]
      const matching = all.filter(({ at }) => at >= from && at <= to)
      const page = Number(url.searchParams.get("page"))
      expect(page).toBeLessThanOrEqual(10)
      return Response.json({
        total_count: matching.length,
        incomplete_results: false,
        items: matching.slice((page - 1) * 100, page * 100).map(({ id }) => ({
          id,
          full_name: `someone/bot-${id}`,
          owner: { id: 1 },
          private: false,
          fork: false,
          default_branch: "main",
          pushed_at: null,
          stargazers_count: 0,
          topics: ["nawah-bot"],
        })),
      })
    })
    return Effect.gen(function* () {
      yield* TestClock.setTime(Date.UTC(2026, 11, 22))
      const found = yield* (yield* GitHub).search("nawah-bot")
      expect([found.repositories.length, found.complete]).toEqual([1500, true])
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect("says when results may be missing", () => {
    const fake = fakeGitHub(Array.from({ length: 150 }, (_, i) => repository(i + 1)))
    fake.intercept((url) => (url.searchParams.get("page") === "2" ? new Response("", { status: 502 }) : undefined))
    return Effect.gen(function* () {
      const found = yield* passing((yield* GitHub).search("nawah-bot"))
      expect([found.repositories.length, found.complete]).toEqual([100, false])
    }).pipe(Effect.provide(fake.layer))
  })
})

describe("GitHub requests", () => {
  it.effect("leaves a tenth of the quota alone until it is given anew", () => {
    const fake = fakeGitHub([repository(1)])
    const quota = (remaining: number) => ({
      "x-ratelimit-resource": "core",
      "x-ratelimit-limit": "1000",
      "x-ratelimit-remaining": String(remaining),
      "x-ratelimit-reset": "3600",
    })
    let remaining = 102
    fake.intercept(() => new Response("a".repeat(40), { headers: quota(--remaining) }))
    return Effect.gen(function* () {
      const github = yield* GitHub
      yield* github.head("someone/bot-1")
      yield* github.head("someone/bot-1")
      expect((yield* Effect.flip(github.head("someone/bot-1"))).reason).toBe("rate-limited")
      expect(fake.requests).toHaveLength(2)
      // Files come from another host, and the search has a quota of its own.
      yield* github.file("someone/bot-1", "a".repeat(40), "x", 100)
      yield* TestClock.setTime(3600_000)
      yield* github.head("someone/bot-1")
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect("stops at a budget, tries again included", () => {
    const fake = fakeGitHub([repository(1)])
    fake.intercept(() => new Response("", { status: 500 }))
    return Effect.gen(function* () {
      const github = yield* GitHub
      const work = Effect.andThen(Effect.flip(github.head("someone/bot-1")), Effect.flip(github.head("someone/bot-1")))
      const error = yield* passing(work.pipe(Effect.provideService(RequestBudget, { api: 4, files: 0 })))
      expect(error.reason).toBe("over-budget")
      expect(fake.requests).toHaveLength(4)
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect("sends the token to the API only", () => {
    const fake = fakeGitHub([{ ...repository(1), files: { "a b.md": "hi" } }])
    return Effect.gen(function* () {
      const github = yield* GitHub
      const commit = yield* github.head("someone/bot-1")
      expect(new TextDecoder().decode(yield* github.file("someone/bot-1", commit, "a b.md", 10))).toBe("hi")
      expect(fake.headers).toEqual([
        { host: "api.github.com", authorization: "Bearer the-token" },
        { host: "raw.githubusercontent.com", authorization: undefined },
      ])
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect("stops a download at its limit, whatever the server said its size is", () => {
    const fake = fakeGitHub([{ ...repository(1), files: { "a.md": "x".repeat(11) } }])
    let pulled = 0
    return Effect.gen(function* () {
      const github = yield* GitHub
      const commit = yield* github.head("someone/bot-1")
      expect((yield* Effect.flip(github.file("someone/bot-1", commit, "a.md", 10))).reason).toBe("too-large")
      fake.intercept(
        () =>
          new Response(
            new ReadableStream({
              pull: (controller) => {
                pulled++
                controller.enqueue(new Uint8Array(1024))
              },
            }),
          ),
      )
      expect((yield* Effect.flip(github.file("someone/bot-1", commit, "a.md", 4096))).reason).toBe("too-large")
      expect(pulled).toBeLessThan(20)
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect("follows a renamed repository, but never to another host", () => {
    const fake = fakeGitHub([repository(1)])
    const to = (location: string) =>
      fake.intercept((url) =>
        url.pathname === "/repos/someone/old" ? new Response(null, { status: 301, headers: { location } }) : undefined,
      )
    return Effect.gen(function* () {
      const github = yield* GitHub
      to("https://api.github.com/repos/someone/bot-1")
      expect((yield* github.repository("someone/old")).full_name).toBe("someone/bot-1")
      to("https://evil.example/repos/someone/bot-1")
      expect((yield* passing(Effect.flip(github.repository("someone/old")))).reason).toBe("unavailable")
      expect(fake.requests.some((url) => url.includes("evil.example"))).toBe(false)
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect("waits for a short rate limit and gives up on a long one", () => {
    const fake = fakeGitHub([repository(1)])
    let limited = 1
    const limit = (headers: Record<string, string>) =>
      fake.intercept(() => (limited-- > 0 ? new Response("", { status: 403, headers }) : undefined))
    return Effect.gen(function* () {
      const github = yield* GitHub
      limit({ "retry-after": "30" })
      expect((yield* passing(github.repository("someone/bot-1"))).id).toBe(1)
      limited = 1
      limit({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": "99999" })
      expect((yield* Effect.flip(github.repository("someone/bot-1"))).reason).toBe("rate-limited")
      limited = 99
      limit({})
      expect((yield* Effect.flip(github.repository("someone/bot-1"))).reason).toBe("refused")
    }).pipe(Effect.provide(fake.layer))
  })
})
