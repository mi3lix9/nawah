import { BunHttpServer } from "@effect/platform-bun"
import { it } from "@effect/vitest"
import { type RelayAddress, RelayPhone } from "@nawah/contracts"
import { Effect, Layer, Schema } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { makeTestApp } from "../../test/support.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { pushApp } from "./fixtures.ts"
import { PushRelay, RELAY_LIMITS } from "./PushRelay.ts"
import { PushRelayRoutes } from "./relayRoutes.ts"

const served = <A, E, R>(app: Layer.Layer<A, E, R>) =>
  HttpRouter.serve(PushRelayRoutes).pipe(Layer.provideMerge(BunHttpServer.layer({ port: 0 })), Layer.provideMerge(app))

const post = (path: string, body: unknown) =>
  Effect.gen(function* () {
    const { address } = yield* HttpServer.HttpServer
    const url = `${HttpServer.formatAddress(address).replace(/\/$/, "")}/api/push-relay/${path}`
    return yield* Effect.promise(() => fetch(url, { method: "POST", body: JSON.stringify(body) }))
  })
const register = (body: object) =>
  Effect.gen(function* () {
    const res = yield* post("register", { kind: "android", language: "en", ...body })
    expect(res.status).toBe(200)
    return Schema.decodeUnknownSync(RelayPhone)(yield* Effect.promise(() => res.json())).address
  })

const app = await pushApp()
/** What Google was sent for a phone: all of it. */
const sent = (token: string) =>
  app.state.calls.flatMap((c) => {
    if (typeof c.body !== "string" || !c.url.endsWith("/messages:send")) return []
    const { message } = JSON.parse(c.body) as { message: { token: string; data: object } }
    return message.token === token ? [message.data] : []
  })

it.layer(served(app.layer), { timeout: 120_000 })("the relay", (it) => {
  it.effect("says that a message came, in the phone's language, whatever else it is asked to say", () =>
    Effect.gen(function* () {
      const [en, ar] = [yield* register({ token: "en" }), yield* register({ token: "ar", language: "ar" })]
      expect((yield* post("send", { address: en, title: "Ann", body: "a secret", server: "acme" })).status).toBe(204)
      expect((yield* post("send", { address: ar })).status).toBe(204)
      const always = { channelId: "messages", tag: "relay", title: "Nawah" }
      expect(sent("en")).toEqual([{ ...always, body: "New message" }])
      expect(sent("ar")).toEqual([{ ...always, body: "رسالة جديدة" }])
    }),
  )

  it.effect("an iPhone too", () =>
    Effect.gen(function* () {
      const token = "cd".repeat(32)
      const address = yield* register({ kind: "ios", token })
      expect((yield* post("send", { address })).status).toBe(204)
      expect(app.toApple(token).map((x) => x.aps.alert)).toEqual([{ title: "Nawah", body: "New message" }])
    }),
  )

  it.effect("the address stays while the token does; a new one ends the old", () =>
    Effect.gen(function* () {
      const first = yield* register({ token: "stay" })
      expect(yield* register({ token: "stay", address: first })).toBe(first)
      // Without the old one (the app was signed out): a new address.
      const second = yield* register({ token: "stay" })
      expect(second).not.toBe(first)
      expect((yield* post("send", { address: first })).status).toBe(410)
      // The token changed: the old address must not reach whoever has that token later.
      const third = yield* register({ token: "moved", address: second })
      expect((yield* post("send", { address: second })).status).toBe(410)
      expect((yield* post("send", { address: third })).status).toBe(204)
      expect((yield* post("forget", { address: third })).status).toBe(204)
      expect((yield* post("send", { address: third })).status).toBe(410)
    }),
  )

  it.effect("keeps no address, only its hash, and no more than the spec says", () =>
    Effect.gen(function* () {
      const address = yield* register({ token: "kept" })
      const sql = yield* SqlClient.SqlClient
      const [row] = yield* sql<Record<string, unknown>>`SELECT * FROM push_relay_phones WHERE token = 'kept'`
      expect(Object.keys(row!).toSorted()).toEqual([
        "addressHash",
        "day",
        "kind",
        "language",
        "minute",
        "seenAt",
        "sentMinute",
        "sentToday",
        "token",
        "tokenHash",
      ])
      expect(JSON.stringify(row)).not.toContain(address)
    }),
  )

  it.effect("a phone its push service no longer knows is deleted; one it can't reach is not", () =>
    Effect.gen(function* () {
      const address = yield* register({ token: "gone" })
      app.state.answers.set("gone", "unreachable")
      expect((yield* post("send", { address })).status).toBe(503)
      app.state.answers.set("gone", {
        status: 404,
        body: '{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}',
      })
      expect((yield* post("send", { address })).status).toBe(410)
      app.state.answers.delete("gone")
      expect((yield* post("send", { address })).status).toBe(410)
    }),
  )

  it.effect("limits: a minute and a day for one address, a day in all, and old ones go", () =>
    Effect.gen(function* () {
      const relay = yield* PushRelay
      const sql = yield* SqlClient.SqlClient
      const phone = { kind: "android", language: "en" } as const
      const address = yield* relay.register({ ...phone, token: "busy" })
      const other = yield* relay.register({ ...phone, token: "other" })
      const say = (to: RelayAddress) => Effect.map(relay.send(to), (o) => o._tag)
      for (let i = 0; i < RELAY_LIMITS.perMinute; i++) expect(yield* say(address)).toBe("sent")
      const over = yield* relay.send(address)
      expect(over._tag === "limited" && over.afterMs > 0 && over.afterMs <= 60_000).toBe(true)
      expect(Number((yield* post("send", { address })).headers.get("retry-after"))).toBeGreaterThan(0)
      // One phone's limit is no other's.
      expect(yield* say(other)).toBe("sent")
      yield* TestClock.adjust("1 minute")
      expect(yield* say(address)).toBe("sent")
      yield* sql`UPDATE push_relay_phones SET sent_today = ${RELAY_LIMITS.perDay} WHERE token = 'busy'`
      expect(yield* say(address)).toBe("limited")
      // A new address for the same phone is no way around it.
      const again = yield* relay.register({ ...phone, token: "busy" })
      expect(yield* say(again)).toBe("limited")
      // The dates move, not the clock: a jump of days wakes everything else in the app.
      yield* sql`UPDATE push_relay_phones SET day = day - 1, minute = minute - 1440`
      expect(yield* say(again)).toBe("sent")
      // What didn't arrive counts for nobody else.
      const all = sql<{ sent: number }>`SELECT sum(sent)::int AS sent FROM push_relay_days`
      const [before] = yield* all
      app.state.answers.set("other", { status: 400, body: '{"error":{"details":[{"errorCode":"INVALID_ARGUMENT"}]}}' })
      expect(yield* say(other)).toBe("refused")
      app.state.answers.delete("other")
      expect(yield* all).toEqual([before])
      yield* sql`UPDATE push_relay_days SET sent = ${RELAY_LIMITS.inAll}`
      expect(yield* say(other)).toBe("limited")
      yield* sql`UPDATE push_relay_phones SET seen_at = seen_at - ${271 * 86_400_000} WHERE token = 'other'`
      yield* relay.register({ ...phone, token: "newer" })
      expect(yield* say(other)).toBe("gone")
    }),
  )

  it.effect("refuses what isn't a phone, and too many registrations from one place", () =>
    Effect.gen(function* () {
      for (const body of [null, {}, { token: "x" }, { token: "../../other", kind: "ios", language: "en" }])
        expect((yield* post("register", body)).status).toBe(400)
      expect((yield* post("send", { address: "x" })).status).toBe(400)
      let status = 200
      for (let i = 0; i <= RELAY_LIMITS.registrationsPerHour && status === 200; i++)
        status = (yield* post("register", { kind: "android", language: "en", token: "same" })).status
      expect(status).toBe(429)
    }),
  )
})

it.layer(served(makeTestApp(PhotoStore.layerMemory)), { timeout: 120_000 })("a server that is no relay", (it) => {
  it.effect("has none of it", () =>
    Effect.gen(function* () {
      for (const path of ["register", "send", "forget"]) expect((yield* post(path, {})).status).toBe(404)
    }),
  )
})
