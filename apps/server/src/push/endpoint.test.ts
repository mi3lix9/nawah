import { it } from "@effect/vitest"
import { Effect, Fiber, Layer } from "effect"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { Remote, RemoteError } from "../media/Remote.ts"
import { parseEndpoint, postPublic } from "./endpoint.ts"
import { PushHttp } from "./PushHttp.ts"

it("takes https addresses of public-looking hosts only", () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://push.example.com:443/x"])
    expect(parseEndpoint(ok)).not.toBeNull()
  for (const no of [
    "http://push.example.com/x",
    "https://push.example.com:8443/x",
    "https://user:pass@push.example.com/x",
    "https://127.0.0.1/x",
    "https://2130706433/x",
    "https://0x7f.1/x",
    "https://93.184.216.34/x",
    "https://[::1]/x",
    "https://localhost/x",
    "https://localhost./x",
    "https://api.localhost/x",
    "https://db.internal/x",
    "https://printer.local./x",
    "https://intranet/x",
    "file:///etc/passwd",
    "nope",
  ])
    expect(parseEndpoint(no), no).toBeNull()
})

const post = (ips: ReadonlyArray<string> | null, status = 201) => {
  const reached: Array<string> = []
  const layer = Layer.mergeAll(
    Layer.succeed(
      Remote,
      Remote.of({
        resolve: () => (ips === null ? Effect.fail(new RemoteError({ reason: "no" })) : Effect.succeed(ips)),
        get: () => Effect.fail(new RemoteError({ reason: "no" })),
      }),
    ),
    Layer.succeed(
      PushHttp,
      PushHttp.of({
        postApple: () => Effect.die("not Apple"),
        post: ({ ip }) => {
          reached.push(ip)
          return Effect.succeed({ status, retryAfter: null, body: "" })
        },
      }),
    ),
  )
  return postPublic("https://push.example.com/x", { headers: {}, body: "" }).pipe(
    Effect.map((r) => r.status),
    Effect.catch((e) => Effect.succeed(e)),
    Effect.provide(layer),
    Effect.map((result) => ({ result, reached })),
  )
}

it.effect("connects to the address it checked; one private address among them refuses it for good", () =>
  Effect.gen(function* () {
    expect(yield* post(["93.184.216.34"])).toEqual({ result: 201, reached: ["93.184.216.34"] })
    for (const ips of [["10.0.0.1"], ["93.184.216.34", "127.0.0.1"], ["169.254.169.254"], ["::1"], []]) {
      const { result, reached } = yield* post(ips)
      expect(result).toMatchObject({ _tag: "PushHttpError", retry: false })
      expect(reached).toEqual([])
    }
    // DNS may work again later.
    expect((yield* post(null)).result).toMatchObject({ retry: true })
    // A redirect is an answer like any other, never followed.
    expect(yield* post(["93.184.216.34"], 302)).toEqual({ result: 302, reached: ["93.184.216.34"] })
  }),
)

it.effect("a name server that never answers costs no more than 10 seconds", () =>
  Effect.gen(function* () {
    const silent = Layer.mergeAll(
      Layer.succeed(Remote, Remote.of({ resolve: () => Effect.never, get: () => Effect.never })),
      Layer.succeed(
        PushHttp,
        PushHttp.of({
          postApple: () => Effect.die("not Apple"),
          post: () => Effect.never,
        }),
      ),
    )
    const sending = yield* postPublic("https://push.example.com/x", { headers: {}, body: "" }).pipe(
      Effect.flip,
      Effect.provide(silent),
      Effect.forkChild,
    )
    yield* TestClock.adjust("10 seconds")
    expect(yield* Fiber.join(sending)).toMatchObject({ _tag: "PushHttpError", retry: true })
  }),
)
