import { it } from "@effect/vitest"
import { BunHttpServer } from "@effect/platform-bun"
import { OPEN_RULES } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { expect } from "vitest"
import { post } from "../../scripts/client.ts"
import { fakeOutside } from "../../test/connections.ts"
import { baseUrl, Server } from "../../test/httpServer.ts"
import { eventually, makeTestApp } from "../../test/support.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { EMAIL_CODE } from "./EmailCodes.ts"
import { AuthRoutes } from "./routes.ts"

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

const outside = fakeOutside()
const EmailServer = HttpRouter.serve(AuthRoutes).pipe(
  Layer.provideMerge(BunHttpServer.layer({ port: 0 })),
  Layer.provideMerge(
    makeTestApp(PhotoStore.layerMemory, {
      outsideHttp: outside.layer,
      resendApiKey: "re_test",
      inbound: { trustProxy: true },
      owner: {
        ...OPEN_SETTINGS,
        rules: { ...OPEN_RULES, email: true, signUp: "invite", createGroups: "owner" },
        setupCode: "let-me-in-now",
        emailFrom: "codes@acme.test",
      },
    }),
  ),
)

it.layer(EmailServer, { timeout: 120_000 })("email codes and refusals over HTTP", (it) => {
  const call = (path: string, body: unknown, ip = "10.0.0.1") =>
    Effect.flatMap(baseUrl, (url) =>
      Effect.promise(async () => {
        const res = await fetch(`${url}/api/auth/${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify(body),
        })
        const text = await res.text()
        return { status: res.status, json: (text ? JSON.parse(text) : null) as { field?: string; token?: string } }
      }),
    )

  it.effect("a refusal is a 403 naming its field; blank codes count as none", () =>
    Effect.gen(function* () {
      const none = yield* call("sign-up", { ...ok, inviteCode: " ", emailCode: "", setupCode: "" })
      expect([none.status, none.json.field]).toEqual([403, "inviteCode"])
      const setup = yield* call("sign-up", { ...ok, setupCode: "guess" })
      expect([setup.status, setup.json.field]).toEqual([403, "setupCode"])
      const malformed = yield* call("sign-up", { ...ok, emailCode: "12ab" })
      expect([malformed.status, malformed.json.field]).toEqual([400, "emailCode"])
      expect((yield* call("sign-up", { ...ok, setupCode: " let-me-in-now " })).status).toBe(200)
    }),
  )

  it.effect("reset: the same 204 with and without an account; the emailed code signs in", () =>
    Effect.gen(function* () {
      const unknown = yield* call("email-code", { email: "nobody@test.dev", purpose: "reset" })
      const known = yield* call("email-code", { email: ok.email.toUpperCase(), purpose: "reset" })
      expect(unknown).toEqual({ status: 204, json: null })
      expect(known).toEqual(unknown)
      const calls = yield* eventually(
        Effect.sync(() => outside.state.calls),
        (c) => c.length > 0,
      )
      const { to, text } = calls[0]!.json as { to: Array<string>; text: string }
      expect(to).toEqual([ok.email])
      const reset = { email: ok.email, code: text.slice(0, 6), password: "brand new pass" }
      const short = yield* call("reset-password", { ...reset, password: "short" })
      expect([short.status, short.json.field]).toEqual([400, "password"])
      const stranger = yield* call("reset-password", { ...reset, email: "nobody@test.dev" })
      expect([stranger.status, stranger.json.field]).toEqual([403, "emailCode"])
      const done = yield* call("reset-password", reset)
      expect(done.status).toBe(200)
      expect(done.json.token).toBeTruthy()
      expect((yield* call("reset-password", reset)).status).toBe(403)
    }),
  )

  it.effect("one client IP over its limit gets a 429, another doesn't", () =>
    Effect.gen(function* () {
      const ask = (ip: string) => call("email-code", { email: "nobody@test.dev", purpose: "reset" }, ip)
      for (let i = 0; i < EMAIL_CODE.perIp; i++) expect((yield* ask("10.0.0.9")).status).toBe(204)
      expect((yield* ask("10.0.0.9")).status).toBe(429)
      expect((yield* ask("10.0.0.10")).status).toBe(204)
      expect((yield* call("email-code", { email: "nope", purpose: "reset" })).status).toBe(400)
    }),
  )
})
