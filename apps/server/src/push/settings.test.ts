import { it } from "@effect/vitest"
import { ConfigProvider, Effect } from "effect"
import { expect } from "vitest"
import { newVapidKeys } from "./crypto.ts"
import { newServiceAccountPem } from "./fixtures.ts"
import { PUSH_OFF, pushKeys } from "./settings.ts"

const read = (env: Record<string, string>) =>
  pushKeys.pipe(Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))))
const refused = (env: Record<string, string>) => Effect.map(Effect.flip(read(env)), (e) => String(e.message))

it.effect("nothing set, or set empty: push is off and the server starts", () =>
  Effect.gen(function* () {
    expect(yield* read({})).toEqual(PUSH_OFF)
    expect(yield* read({ VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: " ", FCM_SERVICE_ACCOUNT: "" })).toEqual(PUSH_OFF)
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
