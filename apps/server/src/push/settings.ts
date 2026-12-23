import { Config, Context, Effect, Schema } from "effect"
import { BadSetting } from "../config/ownerSettings.ts"
import { importServiceAccountKey, importVapidKey } from "./crypto.ts"

/** What the server can send with; null: that kind is off. The private keys are `CryptoKey`s, which can't be printed. */
export interface PushKeys {
  readonly web: { readonly publicKey: string; readonly key: CryptoKey; readonly subject: string } | null
  readonly fcm: { readonly projectId: string; readonly clientEmail: string; readonly key: CryptoKey } | null
  /** Runs the worker. Off in tests, which run its rounds themselves. */
  readonly worker: boolean
}

export const PUSH_OFF: PushKeys = { web: null, fcm: null, worker: false }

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
  return { web, fcm, worker: web !== null || fcm !== null } satisfies PushKeys
})
