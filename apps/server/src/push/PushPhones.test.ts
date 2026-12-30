import { it } from "@effect/vitest"
import type { NewPushDevice, Person, PushLanguage } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { person, send } from "../../test/support.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { pushApp, pushNow, RELAY, sessionOf } from "./fixtures.ts"
import { PushDevices } from "./PushDevices.ts"
import { deliver } from "./PushWorker.ts"

// What a phone is sent. Who is notified, and when, is the same for every device: PushWorker.test.ts.

const app = await pushApp()
let n = 0
const iphone = () => (++n).toString(16).padStart(64, "0")

const withDevice = (who: Person, device: NewPushDevice, language?: PushLanguage) =>
  Effect.gen(function* () {
    yield* (yield* PushDevices).register(who.id, yield* sessionOf(who.id), device, language)
  })
const chatOf = (a: Person, b: Person) =>
  Effect.flatMap(Effect.service(ConversationService), (c) => c.openChat(a.id, b.id))
const devicesOf = (who: Person) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql`SELECT 1 FROM push_devices WHERE person_id = ${who.id}`.pipe(Effect.map((r) => r.length)),
  )

it.layer(app.layer, { timeout: 120_000 })("phones", (it) => {
  it.effect("an iPhone: the text, the chat, one notification a chat, and a token Apple can check", () =>
    Effect.gen(function* () {
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const token = iphone()
      yield* withDevice(ann, { _tag: "ios", token })
      const chat = yield* chatOf(ann, ben)
      yield* send(ben.id, chat.id, "lunch?")
      yield* pushNow
      yield* send(ben.id, chat.id, "or dinner")
      yield* pushNow
      const [first, second] = app.toApple(token)
      expect(first!.aps).toMatchObject({ alert: { title: "ben", body: "lunch?" }, sound: "default" })
      expect(first!.notice).toMatchObject({ tag: chat.id, conversationId: chat.id })
      expect(second!.aps.alert).toEqual({ title: "ben (2)", body: "or dinner" })
      expect(second!.headers["apns-collapse-id"]).toBe(first!.headers["apns-collapse-id"])
      // Apple takes at most 64 bytes, and isn't told which chat it is in clear.
      expect(first!.headers["apns-collapse-id"]).toMatch(/^[0-9a-f]{32}$/)
      expect(first!.headers).toMatchObject({ "apns-topic": "app.nawah.one", "apns-push-type": "alert" })
      const jwt = first!.headers["authorization"]!.replace("bearer ", "")
      expect(JSON.parse(Buffer.from(jwt.split(".")[0]!, "base64url").toString())).toEqual({
        typ: "JWT",
        alg: "ES256",
        kid: "KEY1234567",
      })
      expect(JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString())).toMatchObject({ iss: "TEAM123456" })
      expect(second!.headers["authorization"]).toBe(first!.headers["authorization"])
    }),
  )

  it.effect("an iPhone that is gone is deleted; a token that ran out is made again", () =>
    Effect.gen(function* () {
      const ben = yield* person("ben")
      for (const answer of [
        { status: 410, body: '{"reason":"Unregistered"}' },
        { status: 400, body: '{"reason":"BadDeviceToken"}' },
      ]) {
        const ann = yield* person("ann")
        const token = iphone()
        yield* withDevice(ann, { _tag: "ios", token })
        app.state.answers.set(token, answer)
        yield* send(ben.id, (yield* chatOf(ann, ben)).id, "hi")
        yield* pushNow
        expect(yield* devicesOf(ann)).toBe(0)
      }
      const cat = yield* person("cat")
      const token = iphone()
      yield* withDevice(cat, { _tag: "ios", token })
      app.state.answers.set(token, { status: 403, body: '{"reason":"ExpiredProviderToken"}' })
      yield* send(ben.id, (yield* chatOf(cat, ben)).id, "hi")
      yield* pushNow
      app.state.answers.delete(token)
      yield* TestClock.adjust("1 minute")
      yield* deliver()
      const [old, fresh] = app.toApple(token)
      expect(fresh!.headers["authorization"]).not.toBe(old!.headers["authorization"])
      expect(yield* devicesOf(cat)).toBe(1)
    }),
  )

  it.effect("the server's own words are in the phone's language", () =>
    Effect.gen(function* () {
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const token = iphone()
      yield* withDevice(ann, { _tag: "ios", token }, "ar")
      yield* (yield* PushDevices).setSettings(ann.id, { hideText: true })
      yield* send(ben.id, (yield* chatOf(ann, ben)).id, "a secret")
      yield* pushNow
      const [got] = app.toApple(token)
      expect(got!.aps.alert).toEqual({ title: "Nawah", body: "رسالة جديدة" })
      expect(JSON.stringify(got)).not.toContain("a secret")
      expect(JSON.stringify(got)).not.toContain("ben")
    }),
  )

  it.effect("Android: everything is in `data`, with whose it is", () =>
    Effect.gen(function* () {
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      yield* withDevice(ann, { _tag: "android", token: "data-only" })
      const chat = yield* chatOf(ann, ben)
      yield* send(ben.id, chat.id, "hi")
      yield* pushNow
      const call = app.state.calls.find((c) => typeof c.body === "string" && c.body.includes("data-only"))
      const { message } = JSON.parse(call!.body as string) as { message: { data: Record<string, string> } }
      expect(Object.keys(message).toSorted()).toEqual(["android", "data", "token"])
      expect(message.data).toMatchObject({ title: "ben", body: "hi", channelId: "messages", tag: chat.id, to: ann.id })
      expect(Object.values(message.data).every((v) => typeof v === "string")).toBe(true)
    }),
  )

  it.effect("behind the relay: it is asked with the address and nothing else", () =>
    Effect.gen(function* () {
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const address = `pr_${"r".repeat(43)}`
      yield* withDevice(ann, { _tag: "relay", address, phone: "ios" })
      const chat = yield* chatOf(ann, ben)
      yield* send(ben.id, chat.id, "a secret")
      yield* pushNow
      const asked = () => app.state.calls.filter((c) => c.url.startsWith(RELAY))
      expect(asked()).toMatchObject([
        { url: `${RELAY}/api/push-relay/send`, headers: { "content-type": "application/json" } },
      ])
      expect(JSON.parse(asked()[0]!.body as string)).toEqual({ address })
      // A server that is no relay says nothing about the phone; only the relay itself can say it is gone.
      app.state.answers.set(address, { status: 404 })
      yield* send(ben.id, chat.id, "again")
      yield* pushNow
      expect(yield* devicesOf(ann)).toBe(1)
      app.state.answers.set(address, { status: 410 })
      yield* send(ben.id, chat.id, "and again")
      yield* pushNow
      expect(yield* devicesOf(ann)).toBe(0)
    }),
  )
})
