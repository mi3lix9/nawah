import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { post } from "../../scripts/client.ts"
import { baseUrl, Server } from "../../test/httpServer.ts"

const signUp = (body: unknown) =>
  Effect.flatMap(baseUrl, (url) => Effect.promise(() => post(url, "/api/auth/sign-up", body)))

const ok = { email: "route@test.dev", password: "correct horse", displayName: "Route Person" }

it.layer(Server, { timeout: 120_000 })("POST /api/auth/sign-up", (it) => {
  it.effect("takes a handle in any case and stores it lowercase; a blank one is picked for you", () =>
    Effect.gen(function* () {
      const a = yield* signUp({ ...ok, email: " Mixed@Test.dev ", handle: " @Mixed_Case " })
      expect(a.status).toBe(200)
      expect((a.json as { person: { handle: string } }).person.handle).toBe("mixed_case")
      const b = yield* signUp({ ...ok, email: "blank@test.dev", handle: "" })
      expect((b.json as { person: { handle: string } }).person.handle).toBe("routeperson")
    }),
  )

  it.effect("names the field at fault: bad email, short password, bad handle, missing name", () =>
    Effect.gen(function* () {
      const field = (body: unknown) => Effect.map(signUp(body), (r) => [r.status, (r.json as { field?: string }).field])
      expect(yield* field({ ...ok, email: "nope" })).toEqual([400, "email"])
      expect(yield* field({ ...ok, password: "short" })).toEqual([400, "password"])
      expect(yield* field({ ...ok, handle: "a-b" })).toEqual([400, "handle"])
      expect(yield* field({ ...ok, displayName: "  " })).toEqual([400, "displayName"])
      expect(yield* field("not json")).toEqual([400, "email"])
    }),
  )

  it.effect("a taken email or handle is a 409 naming which one, whatever its case", () =>
    Effect.gen(function* () {
      yield* signUp({ ...ok, email: "taken@test.dev", handle: "taken_one" })
      const email = yield* signUp({ ...ok, email: "TAKEN@test.dev", handle: "fresh_one" })
      expect([email.status, (email.json as { field: string }).field]).toEqual([409, "email"])
      const handle = yield* signUp({ ...ok, email: "fresh@test.dev", handle: "Taken_One" })
      expect([handle.status, (handle.json as { field: string }).field]).toEqual([409, "handle"])
      expect((handle.json as { message: string }).message).toBe("That handle is taken. Try another.")
    }),
  )

  it.effect("sign-in: a short password is a wrong password (401), a bad email names the field", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const signIn = (body: unknown) => Effect.promise(() => post(url, "/api/auth/sign-in", body))
      const short = yield* signIn({ email: "taken@test.dev", password: "abc" })
      expect([short.status, (short.json as { message: string }).message]).toEqual([401, "Wrong email or password"])
      const bad = yield* signIn({ email: "nope", password: "correct horse" })
      expect([bad.status, (bad.json as { field: string }).field]).toEqual([400, "email"])
    }),
  )
})
