import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { OutsideHttp } from "./OutsideHttp.ts"

/** A local server stands in for the provider: no real network. */
const local = Effect.acquireRelease(
  Effect.sync(() =>
    Bun.serve({
      port: 0,
      fetch: async (req) => {
        const path = new URL(req.url).pathname
        if (path === "/ok") return Response.json({ got: await req.json(), auth: req.headers.get("authorization") })
        if (path === "/text") return new Response("not json")
        return new Response("nope", { status: 503 })
      },
    }),
  ),
  (server) => Effect.sync(() => server.stop(true)),
)

it.layer(OutsideHttp.layer)("OutsideHttp", (it) => {
  it.effect("posts JSON and answers the parsed body; a non-2xx or non-JSON answer fails in words", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const http = yield* OutsideHttp
        const server = yield* local
        const base = `http://localhost:${server.port}`
        const ok = yield* http.request({
          method: "POST",
          url: `${base}/ok`,
          headers: { authorization: "Bearer k" },
          json: { a: 1 },
        })
        expect(ok).toEqual({ got: { a: 1 }, auth: "Bearer k" })
        const down = yield* http.request({ method: "GET", url: `${base}/down` }).pipe(Effect.flip)
        expect(down).toMatchObject({ reason: "the service answered 503", status: 503 })
        const text = yield* http.request({ method: "GET", url: `${base}/text` }).pipe(Effect.flip)
        expect(text.reason).toContain("isn't JSON")
        // The URL never shows up in the error (a Telegram URL holds the token).
        expect(JSON.stringify(down)).not.toContain(base)
      }),
    ),
  )
})
