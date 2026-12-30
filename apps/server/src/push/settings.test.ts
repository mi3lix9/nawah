import { it } from "@effect/vitest"
import { ConfigProvider, Effect } from "effect"
import { expect } from "vitest"
import { newVapidKeys } from "./crypto.ts"
import { newAppleKeyPem, newServiceAccountPem } from "./fixtures.ts"
import { PUSH_OFF, pushKeys } from "./settings.ts"

const read = (env: Record<string, string>) =>
  pushKeys.pipe(Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))))
const refused = (env: Record<string, string>) => Effect.map(Effect.flip(read(env)), (e) => String(e.message))

it.effect("nothing set, or set empty: push is off and the server starts", () =>
  Effect.gen(function* () {
    expect(yield* read({})).toEqual(PUSH_OFF)
    const names = ["VAPID_PUBLIC_KEY", "FCM_SERVICE_ACCOUNT", "APNS_KEY", "NAWAH_PUSH_RELAY", "NAWAH_RUN_PUSH_RELAY"]
    expect(yield* read(Object.fromEntries(names.map((n) => [n, " "])))).toEqual(PUSH_OFF)
  }),
)

it.effect("web push takes all three variables, and a pair", () =>
  Effect.gen(function* () {
    const [a, b] = yield* Effect.promise(() => Promise.all([newVapidKeys(), newVapidKeys()]))
    const env = {
      VAPID_PUBLIC_KEY: a.publicKey,
      VAPID_PRIVATE_KEY: a.privateKey,
      VAPID_SUBJECT: "mailto:owner@acme.com",
    }
    const keys = yield* read(env)
    expect(keys.web?.publicKey).toBe(a.publicKey)
    expect(keys).toMatchObject({ fcm: null, worker: true })
    expect(yield* refused({ VAPID_PUBLIC_KEY: a.publicKey })).toContain("VAPID_PRIVATE_KEY")
    expect(yield* refused({ ...env, VAPID_SUBJECT: "acme" })).toContain("VAPID_SUBJECT")
    const mixed = yield* refused({ ...env, VAPID_PRIVATE_KEY: b.privateKey })
    expect(mixed).toContain("VAPID_PRIVATE_KEY")
    // The message goes to the log: it never repeats a key.
    expect(mixed).not.toContain(b.privateKey)
  }),
)

it.effect("Android takes the key file, as JSON or base64 of it", () =>
  Effect.gen(function* () {
    const pem = yield* Effect.promise(newServiceAccountPem)
    const file = JSON.stringify({ project_id: "acme", client_email: "push@acme", private_key: pem, extra: 1 })
    for (const value of [file, Buffer.from(file).toString("base64")])
      expect(yield* read({ FCM_SERVICE_ACCOUNT: value })).toMatchObject({
        web: null,
        fcm: { projectId: "acme", clientEmail: "push@acme" },
        worker: true,
      })
    const wrong = yield* refused({ FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: "acme", private_key: "s3cret" }) })
    expect(wrong).toContain("FCM_SERVICE_ACCOUNT")
    expect(wrong).not.toContain("s3cret")
  }),
)

it.effect("an iPhone takes Apple's key, its id and the team", () =>
  Effect.gen(function* () {
    const pem = yield* Effect.promise(newAppleKeyPem)
    const env = { APNS_KEY: pem, APNS_KEY_ID: "K1", APNS_TEAM_ID: "T1" }
    const apns = { keyId: "K1", teamId: "T1", topic: "app.nawah.one", origin: "https://api.push.apple.com" }
    expect(yield* read(env)).toMatchObject({ apns, worker: true })
    expect(yield* read({ ...env, APNS_KEY: Buffer.from(pem).toString("base64") })).toMatchObject({ apns })
    expect(yield* read({ ...env, APNS_ENVIRONMENT: "development", APNS_TOPIC: "a.b" })).toMatchObject({
      apns: { topic: "a.b", origin: "https://api.sandbox.push.apple.com" },
    })
    expect(yield* refused({ APNS_KEY: pem })).toContain("APNS_KEY_ID")
    expect(yield* refused({ ...env, APNS_ENVIRONMENT: "sandbox" })).toContain("APNS_ENVIRONMENT")
    const wrong = yield* refused({ ...env, APNS_KEY: "s3cret" })
    expect(wrong).toContain("APNS_KEY")
    expect(wrong).not.toContain("s3cret")
  }),
)

it.effect("the relay: using one needs no key, being one does", () =>
  Effect.gen(function* () {
    expect(yield* read({ NAWAH_PUSH_RELAY: "https://relay.example.com/" })).toMatchObject({
      relay: "https://relay.example.com",
      runRelay: false,
      worker: true,
    })
    for (const url of ["http://relay.example.com", "https://localhost", "relay"])
      expect(yield* refused({ NAWAH_PUSH_RELAY: url })).toContain("NAWAH_PUSH_RELAY")
    expect(yield* refused({ NAWAH_RUN_PUSH_RELAY: "true" })).toContain("FCM_SERVICE_ACCOUNT")
    expect(yield* refused({ NAWAH_RUN_PUSH_RELAY: "maybe" })).toContain("NAWAH_RUN_PUSH_RELAY")
    const pem = yield* Effect.promise(newAppleKeyPem)
    const env = { APNS_KEY: pem, APNS_KEY_ID: "K1", APNS_TEAM_ID: "T1", NAWAH_RUN_PUSH_RELAY: "true" }
    expect(yield* read(env)).toMatchObject({ runRelay: true })
  }),
)
