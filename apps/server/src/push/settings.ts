import { Config, Context, Effect, Schema } from "effect"
import { BadSetting } from "../config/ownerSettings.ts"
import { importAppleKey, importServiceAccountKey, importVapidKey } from "./crypto.ts"
import { parseEndpoint } from "./endpoint.ts"

/** What the server can send with; null: that kind is off. The private keys are `CryptoKey`s, which can't be printed. */
export interface PushKeys {
  readonly web: { readonly publicKey: string; readonly key: CryptoKey; readonly subject: string } | null
  readonly fcm: { readonly projectId: string; readonly clientEmail: string; readonly key: CryptoKey } | null
  readonly apns: {
    readonly key: CryptoKey
    readonly keyId: string
    readonly teamId: string
    /** The app's bundle id. */
    readonly topic: string
    readonly origin: string
  } | null
  /** The relay (an https origin) that reaches the phones there is no key for. */
  readonly relay: string | null
  /** This server is a relay for others. */
  readonly runRelay: boolean
  /** Runs the worker. Off in tests, which run its rounds themselves. */
  readonly worker: boolean
}

export const PUSH_OFF: PushKeys = {
  web: null,
  fcm: null,
  apns: null,
  relay: null,
  runRelay: false,
  worker: false,
}

/** It can notify somebody. */
export const pushOn = (keys: PushKeys): boolean =>
  keys.web !== null || keys.fcm !== null || keys.apns !== null || keys.relay !== null

export const PushKeysRef = Context.Reference<PushKeys>("@nawah/server/push/PushKeys", { defaultValue: () => PUSH_OFF })

/** Trimmed; empty counts as unset. */
const text = (name: string) =>
  Config.String(name).pipe(
    Config.withDefault(""),
    Config.map((v) => v.trim() || null),
  )

/** Names the variable and never its value: two of these are secrets. */
const bad = (message: string) => new BadSetting({ message })

const ServiceAccount = Schema.fromJsonString(
  Schema.Struct({ project_id: Schema.String, client_email: Schema.String, private_key: Schema.String }),
)

/** Reads the push keys (specs/bot-summaries/PUSH.md). Nothing set: push is off. */
export const pushKeys = Effect.gen(function* () {
  const publicKey = yield* text("VAPID_PUBLIC_KEY")
  const privateKey = yield* text("VAPID_PRIVATE_KEY")
  const subject = yield* text("VAPID_SUBJECT")
  let web: PushKeys["web"] = null
  if (publicKey !== null || privateKey !== null || subject !== null) {
    if (publicKey === null || privateKey === null || subject === null)
      return yield* bad("Web push needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT: set all three or none")
    if (!/^(mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/.test(subject))
      return yield* bad("VAPID_SUBJECT must be a mailto: or https: address")
    const key = yield* Effect.tryPromise({
      try: () => importVapidKey(publicKey, privateKey),
      catch: () =>
        bad(
          "VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be a pair of base64url keys: `bun apps/server/src/push/vapidKeys.ts` makes one",
        ),
    })
    web = { publicKey, key, subject }
  }
  const account = yield* text("FCM_SERVICE_ACCOUNT")
  let fcm: PushKeys["fcm"] = null
  if (account !== null) {
    const wrong = () => bad("FCM_SERVICE_ACCOUNT must be a Firebase service account key file, as JSON or base64 of it")
    const json = account.startsWith("{") ? account : Buffer.from(account, "base64").toString("utf8")
    const file = yield* Schema.decodeUnknownEffect(ServiceAccount)(json).pipe(Effect.mapError(wrong))
    const key = yield* Effect.tryPromise({ try: () => importServiceAccountKey(file.private_key), catch: wrong })
    fcm = { projectId: file.project_id, clientEmail: file.client_email, key }
  }
  const appleKey = yield* text("APNS_KEY")
  const keyId = yield* text("APNS_KEY_ID")
  const teamId = yield* text("APNS_TEAM_ID")
  const topic = (yield* text("APNS_TOPIC")) ?? "app.nawah.one"
  const environment = (yield* text("APNS_ENVIRONMENT")) ?? "production"
  let apns: PushKeys["apns"] = null
  if (appleKey !== null || keyId !== null || teamId !== null) {
    if (appleKey === null || keyId === null || teamId === null)
      return yield* bad("iPhone notifications need APNS_KEY, APNS_KEY_ID and APNS_TEAM_ID: set all three or none")
    if (environment !== "production" && environment !== "development")
      return yield* bad("APNS_ENVIRONMENT must be production or development")
    const pem = appleKey.startsWith("-----") ? appleKey : Buffer.from(appleKey, "base64").toString("utf8")
    const key = yield* Effect.tryPromise({
      try: () => importAppleKey(pem),
      catch: () => bad("APNS_KEY must be Apple's .p8 key file, as it is or base64 of it"),
    })
    const origin = `https://api.${environment === "production" ? "" : "sandbox."}push.apple.com`
    apns = { key, keyId, teamId, topic, origin }
  }
  const relayUrl = yield* text("NAWAH_PUSH_RELAY")
  const relay = relayUrl === null ? null : (parseEndpoint(relayUrl)?.origin ?? null)
  if (relayUrl !== null && relay === null) return yield* bad("NAWAH_PUSH_RELAY must be a public https:// address")
  const run = (yield* text("NAWAH_RUN_PUSH_RELAY")) ?? "false"
  if (run !== "true" && run !== "false") return yield* bad("NAWAH_RUN_PUSH_RELAY must be true or false")
  const runRelay = run === "true"
  if (runRelay && fcm === null && apns === null)
    return yield* bad("NAWAH_RUN_PUSH_RELAY needs FCM_SERVICE_ACCOUNT or APNS_KEY")
  const keys = { web, fcm, apns, relay, runRelay, worker: false } satisfies PushKeys
  return { ...keys, worker: pushOn(keys) } satisfies PushKeys
})
