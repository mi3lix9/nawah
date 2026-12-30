import { it } from "@effect/vitest"
import { type SessionId, WORKSPACE_RULES } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { person, send, signedUp, TestApp } from "../../test/support.ts"
import { AuthService } from "../auth/AuthService.ts"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { newBrowser, pushApp, RELAY, sessionOf } from "./fixtures.ts"
import { pushHandlers } from "./handlers.ts"
import { MAX_DEVICES, PushDevices } from "./PushDevices.ts"
import { fanOut } from "./PushWorker.ts"

const app = await pushApp()
const android = (token: string) => ({ _tag: "android" as const, token })
const count = (table: "push_devices" | "push_deliveries" | "push_events") =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{ n: number }>`SELECT count(*)::int AS n FROM ${sql(table)}`.pipe(Effect.map((r) => r[0]!.n)),
  )

it.layer(app.layer, { timeout: 120_000 })("PushDevices", (it) => {
  it.effect("over RPC: what the server sends, my devices and my settings", () =>
    Effect.gen(function* () {
      const ann = yield* person("ann")
      const sessionId = yield* sessionOf(ann.id)
      const rpc = yield* pushHandlers.pipe(Effect.provideService(CurrentPerson, { personId: ann.id, sessionId }))
      expect(yield* rpc["push.server"]()).toEqual({
        webKey: app.keys.web!.publicKey,
        android: true,
        ios: true,
        relay: RELAY,
      })
      const device = yield* rpc["push.register"]({ device: android("over-rpc") })
      expect(device).toMatchObject({ kind: "android", current: true })
      expect(yield* rpc["push.devices"]({})).toEqual([device])
      expect(yield* rpc["push.settings"]()).toEqual({ enabled: true, hideText: false })
      expect(yield* rpc["push.setSettings"]({ patch: { hideText: true } })).toEqual({ enabled: true, hideText: true })
      expect(yield* rpc["push.setSettings"]({ patch: { enabled: false } })).toEqual({ enabled: false, hideText: true })
      yield* rpc["push.remove"]({ id: device.id })
      expect(yield* rpc["push.devices"]({})).toEqual([])
    }),
  )

  it.effect("the same address is the same device; a new one replaces the session's old one", () =>
    Effect.gen(function* () {
      const devices = yield* PushDevices
      const ann = yield* person("ann")
      const session = yield* sessionOf(ann.id)
      const first = yield* devices.register(ann.id, session, android("same-1"))
      expect(yield* devices.register(ann.id, session, android("same-1"))).toEqual(first)
      const second = yield* devices.register(ann.id, session, android("same-2"))
      expect((yield* devices.list(ann.id, session)).map((d) => d.id)).toEqual([second.id])
    }),
  )

  it.effect("iPhones are listed only to an app that asks for them, also one behind the relay", () =>
    Effect.gen(function* () {
      const ann = yield* person("ann")
      const sessionId = yield* sessionOf(ann.id)
      const rpc = yield* pushHandlers.pipe(Effect.provideService(CurrentPerson, { personId: ann.id, sessionId }))
      const devices = [
        { _tag: "ios" as const, token: "ab".repeat(32) },
        { _tag: "relay" as const, address: `pr_${"i".repeat(43)}`, phone: "ios" as const },
      ]
      for (const device of devices) {
        const mine = yield* rpc["push.register"]({ device })
        expect(mine).toMatchObject({ kind: "ios", current: true })
        expect(yield* rpc["push.devices"]({})).toEqual([])
        expect(yield* rpc["push.devices"]({ ios: true })).toEqual([mine])
      }
      // An Android phone behind the relay is one any app can read.
      const relay = { _tag: "relay" as const, address: `pr_${"a".repeat(43)}`, phone: "android" as const }
      yield* rpc["push.register"]({ device: relay })
      expect(yield* rpc["push.devices"]({})).toMatchObject([{ kind: "android" }])
    }),
  )

  it.effect("refuses a wrong web address or keys, and another person's device", () =>
    Effect.gen(function* () {
      const devices = yield* PushDevices
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const session = yield* sessionOf(ann.id)
      const good = (yield* Effect.promise(() => newBrowser("https://push.example.com/a"))).device
      const refused = (device: typeof good) => Effect.flip(devices.register(ann.id, session, device))
      for (const endpoint of ["http://push.example.com/a", "https://127.0.0.1/a", "https://localhost/a"])
        expect(yield* refused({ ...good, endpoint })).toMatchObject({ _tag: "Invalid" })
      expect(yield* refused({ ...good, keys: { ...good.keys, auth: "AA" } })).toMatchObject({ _tag: "Invalid" })
      const mine = yield* devices.register(ann.id, session, good)
      expect(yield* Effect.flip(devices.remove(ben.id, mine.id))).toMatchObject({ _tag: "NotFound" })
      // A session that isn't theirs takes no device.
      expect(yield* Effect.flip(devices.register(ben.id, session, android("stolen")))).toMatchObject({
        _tag: "Conflict",
      })
    }),
  )

  it.effect("signing out deletes that session's device and what waits for it, and no other", () =>
    Effect.gen(function* () {
      const devices = yield* PushDevices
      const auth = yield* AuthService
      const sql = yield* SqlClient.SqlClient
      const ann = yield* signedUp("ann")
      const ben = yield* person("ben")
      const me = ann.person.id
      const phone = yield* sessionOf(me)
      yield* devices.register(me, phone, android("out-phone"))
      const handle = ann.person.handle
      yield* auth.signIn({ email: `${handle}@test.dev`, password: "correct horse" })
      const [other] = yield* sql<{ id: SessionId }>`SELECT id FROM sessions WHERE person_id = ${me} AND id <> ${phone}`
      const laptop = yield* devices.register(me, other!.id, android("out-laptop"))
      const chat = yield* (yield* ConversationService).openChat(me, ben.id)
      yield* send(ben.id, chat.id, "hi")
      yield* fanOut()
      const waiting = sql`
        SELECT d.address FROM push_deliveries x JOIN push_devices d ON d.id = x.device_id WHERE d.person_id = ${me}`
      expect(yield* waiting).toHaveLength(2)
      yield* auth.signOut(ann.token)
      expect((yield* devices.list(me, other!.id)).map((d) => d.id)).toEqual([laptop.id])
      expect(yield* waiting).toEqual([{ address: "out-laptop" }])
      // Signing out the rest from another session deletes theirs too.
      yield* auth.revokeSession(me, other!.id)
      expect(yield* sql`SELECT 1 FROM push_devices WHERE person_id = ${me}`).toEqual([])
    }),
  )

  it.effect("another person on the same browser takes it over, without what waited for the first", () =>
    Effect.gen(function* () {
      const devices = yield* PushDevices
      const sql = yield* SqlClient.SqlClient
      const [ann, ben, cat] = [yield* person("ann"), yield* person("ben"), yield* person("cat")]
      yield* devices.register(ann.id, yield* sessionOf(ann.id), android("shared"))
      const chat = yield* (yield* ConversationService).openChat(ann.id, cat.id)
      yield* send(cat.id, chat.id, "for ann only")
      yield* fanOut()
      yield* devices.register(ben.id, yield* sessionOf(ben.id), android("shared"))
      expect(yield* devices.list(ann.id, yield* sessionOf(ann.id))).toEqual([])
      expect(
        yield* sql`
        SELECT 1 FROM push_deliveries x JOIN push_devices d ON d.id = x.device_id WHERE d.address = 'shared'`,
      ).toEqual([])
    }),
  )

  it.effect(`keeps the newest ${MAX_DEVICES}`, () =>
    Effect.gen(function* () {
      const devices = yield* PushDevices
      const sql = yield* SqlClient.SqlClient
      const ann = yield* person("ann")
      const first = yield* sessionOf(ann.id)
      for (let i = 0; i <= MAX_DEVICES; i++) {
        const id = `${ann.id}-s${i}` as SessionId
        yield* sql`INSERT INTO sessions (token_hash, id, person_id, created_at, expires_at)
                   VALUES (${id}, ${id}, ${ann.id}, ${i}, 1e15)`
        yield* devices.register(ann.id, id, android(`many-${i}`))
      }
      expect(yield* devices.list(ann.id, first)).toHaveLength(MAX_DEVICES)
      expect(yield* sql`SELECT 1 FROM push_devices WHERE address = 'many-0'`).toEqual([])
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("a server without keys", (it) => {
  it.effect("says push is off, takes no device and writes nothing down", () =>
    Effect.gen(function* () {
      const devices = yield* PushDevices
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      expect(devices.server).toEqual({ webKey: null, android: false, ios: false, relay: null })
      const refused = devices.register(ann.id, yield* sessionOf(ann.id), android("x"))
      expect(yield* Effect.flip(refused)).toMatchObject({ _tag: "Invalid" })
      const chat = yield* (yield* ConversationService).openChat(ann.id, ben.id)
      yield* send(ann.id, chat.id, "hi")
      expect(yield* count("push_events")).toBe(0)
    }),
  )
})

const workspace = await pushApp({ ...OPEN_SETTINGS, rules: WORKSPACE_RULES, setupCode: "code" })
it.layer(workspace.layer, { timeout: 120_000 })("a workspace", (it) => {
  it.effect("someone who isn't in it registers no device", () =>
    Effect.gen(function* () {
      const ann = yield* person("ann")
      const refused = (yield* PushDevices).register(ann.id, yield* sessionOf(ann.id), android("w"))
      expect(yield* Effect.flip(refused)).toMatchObject({ _tag: "Forbidden" })
      expect(yield* count("push_devices")).toBe(0)
    }),
  )
})
