import {
  type PersonId,
  type PushLanguage,
  type PushNotice,
  PushNotice as PushNoticeSchema,
  RELAY_PATH,
} from "@nawah/contracts"
import { Context, Effect, Layer, Schema, Semaphore } from "effect"
import { Remote } from "../media/Remote.ts"
import { now, sha256 } from "../util.ts"
import { encrypt, signJwt } from "./crypto.ts"
import { postPublic } from "./endpoint.ts"
import { relayWords, whyLine } from "./notice.ts"
import { PushHttp, type PushHttpError, type PushResponse } from "./PushHttp.ts"
import { type PushKeys, PushKeysRef } from "./settings.ts"

/** How long a push service keeps a notification for a device that is off. */
const TTL_SECONDS = 86_400
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging"

export interface DeviceAddress {
  readonly id: string
  readonly kind: string
  readonly address: string
  readonly p256dh: string | null
  readonly auth: string | null
  readonly language: PushLanguage
  readonly personId: PersonId
}

/** A phone as the relay knows it: whose it is, it can't say. */
export interface RelayedPhone {
  readonly kind: string
  readonly address: string
  readonly language: PushLanguage
}

/** What a phone shows, and what the app reads (PUSH.md, Phones). */
interface PhoneMessage {
  readonly title: string
  readonly body: string
  /** One notification per tag. */
  readonly tag: string
  /** Strings, beside the text. */
  readonly data: Readonly<Record<string, string>>
}

/** The Android notification channel. The app makes it, with its name (apps/one/src/app/push.android.ts). */
const CHANNEL = "messages"
/** Apple refuses a token older than an hour, and one made anew too often. */
const APPLE_TOKEN_MS = 40 * 60_000

export type Outcome =
  | { readonly _tag: "sent" }
  /** The push service doesn't know this device any more. */
  | { readonly _tag: "gone" }
  | { readonly _tag: "retry"; readonly reason: string; readonly afterMs: number }
  /** It will never take this one. */
  | { readonly _tag: "refused"; readonly reason: string }

/** `retry-after`: seconds or a date; 0 when missing or unreadable. */
export const retryAfterMs = (header: string | null, t: number): number => {
  if (header === null) return 0
  if (/^\d+$/.test(header.trim())) return Number(header) * 1000
  const at = Date.parse(header)
  return Number.isNaN(at) ? 0 : Math.max(0, at - t)
}

const busy = (res: PushResponse, t: number): Outcome => ({
  _tag: "retry",
  reason: `it answered ${res.status}`,
  afterMs: retryAfterMs(res.retryAfter, t),
})
const isBusy = (status: number) => status === 408 || status === 429 || status >= 500

const FcmError = Schema.fromJsonString(
  Schema.Struct({
    error: Schema.Struct({
      details: Schema.optionalKey(Schema.Array(Schema.Struct({ errorCode: Schema.optionalKey(Schema.String) }))),
    }),
  }),
)
const GoogleToken = Schema.fromJsonString(Schema.Struct({ access_token: Schema.String, expires_in: Schema.Number }))
const AppleError = Schema.fromJsonString(Schema.Struct({ reason: Schema.String }))
const encodeNotice = Schema.encodeEffect(Schema.fromJsonString(PushNoticeSchema))

const phoneMessage = Effect.fnUntraced(function* (device: DeviceAddress, notice: PushNotice) {
  const why = whyLine(notice, device.language)
  return {
    title: notice.title,
    body: why === null ? notice.body : `${notice.body}\n${why}`,
    tag: notice.tag,
    data: { to: device.personId, notice: yield* encodeNotice(notice).pipe(Effect.orDie) },
  } satisfies PhoneMessage
})

/** Hands one notification to a device's push service. Never fails: the outcome says what to do with it. */
export class PushSender extends Context.Service<
  PushSender,
  {
    send(device: DeviceAddress, notice: PushNotice): Effect.Effect<Outcome>
    /** For another server: only that a message came, in this server's own words. */
    sendRelayed(phone: RelayedPhone): Effect.Effect<Outcome>
  }
>()("@nawah/server/push/PushSender") {
  static readonly layer = Layer.effect(
    PushSender,
    Effect.gen(function* () {
      const keys = yield* PushKeysRef
      const http = yield* PushHttp
      const remote = yield* Remote
      const post = (url: string, request: Parameters<typeof postPublic>[1]) =>
        postPublic(url, request).pipe(Effect.provideService(PushHttp, http), Effect.provideService(Remote, remote))

      const sendWeb = Effect.fnUntraced(function* (
        web: NonNullable<PushKeys["web"]>,
        device: DeviceAddress,
        notice: PushNotice,
      ) {
        const t = yield* now
        const json = yield* encodeNotice(notice).pipe(Effect.orDie)
        const body = yield* Effect.promise(() =>
          encrypt(new TextEncoder().encode(json), { p256dh: device.p256dh ?? "", auth: device.auth ?? "" }),
        )
        const jwt = yield* Effect.promise(() =>
          signJwt(web.key, {
            aud: new URL(device.address).origin,
            exp: Math.floor(t / 1000) + 12 * 3600,
            sub: web.subject,
          }),
        )
        const res = yield* post(device.address, {
          headers: {
            authorization: `vapid t=${jwt}, k=${web.publicKey}`,
            "content-encoding": "aes128gcm",
            "content-type": "application/octet-stream",
            ttl: String(TTL_SECONDS),
            urgency: "high",
            // The service keeps only the newest of a topic. A hash: it can't tell the chat, or that two people share one.
            topic: sha256(`${device.id}:${notice.tag}`).slice(0, 32),
          },
          body,
        })
        if (res.status >= 200 && res.status < 300) return { _tag: "sent" } satisfies Outcome
        if (res.status === 404 || res.status === 410) return { _tag: "gone" } satisfies Outcome
        if (isBusy(res.status)) return busy(res, t)
        return { _tag: "refused", reason: `it answered ${res.status}` } satisfies Outcome
      })

      let access: { readonly token: string; readonly until: number } | null = null
      const lock = Semaphore.makeUnsafe(1)
      /** Google's access token, kept until a minute before it ends; an `Outcome` when there is none to be had. */
      const accessToken = Effect.fnUntraced(function* (fcm: NonNullable<PushKeys["fcm"]>) {
        const t = yield* now
        if (access !== null && access.until > t) return access.token
        const iat = Math.floor(t / 1000)
        const assertion = yield* Effect.promise(() =>
          signJwt(fcm.key, { iss: fcm.clientEmail, scope: FCM_SCOPE, aud: GOOGLE_TOKEN_URL, iat, exp: iat + 3600 }),
        )
        const res = yield* post(GOOGLE_TOKEN_URL, {
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion,
          }).toString(),
        })
        if (isBusy(res.status)) return busy(res, t)
        const found = yield* Schema.decodeUnknownEffect(GoogleToken)(res.body).pipe(Effect.option)
        if (res.status !== 200 || found._tag === "None")
          return {
            _tag: "refused",
            reason: `Google refused the service account (${res.status})`,
          } satisfies Outcome
        access = { token: found.value.access_token, until: t + (found.value.expires_in - 60) * 1000 }
        return access.token
      }, lock.withPermits(1))

      const sendAndroid = Effect.fnUntraced(function* (
        fcm: NonNullable<PushKeys["fcm"]>,
        address: string,
        message: PhoneMessage,
      ) {
        const token = yield* accessToken(fcm)
        if (typeof token !== "string") return token
        const t = yield* now
        const res = yield* post(
          `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(fcm.projectId)}/messages:send`,
          {
            headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
            body: JSON.stringify({
              message: {
                token: address,
                // No `notification`: with one, Google shows it itself while the app is closed, and a tap can't say which chat.
                data: {
                  ...message.data,
                  title: message.title,
                  body: message.body,
                  channelId: CHANNEL,
                  tag: message.tag,
                },
                // No `collapse_key`: Google keeps only four of them for a phone that is off. The tag replaces on the phone.
                android: { priority: "HIGH", ttl: `${TTL_SECONDS}s` },
              },
            }),
          },
        )
        if (res.status === 200) return { _tag: "sent" } satisfies Outcome
        const error = yield* Schema.decodeUnknownEffect(FcmError)(res.body).pipe(Effect.option)
        const code =
          error._tag === "Some"
            ? error.value.error.details?.find((d) => d.errorCode !== undefined)?.errorCode
            : undefined
        if (code === "SENDER_ID_MISMATCH")
          yield* Effect.logWarning(
            "An Android app was built with another Firebase project than FCM_SERVICE_ACCOUNT: to reach the app from the stores, use NAWAH_PUSH_RELAY",
          )
        if (code === "UNREGISTERED" || code === "SENDER_ID_MISMATCH") return { _tag: "gone" } satisfies Outcome
        if (isBusy(res.status)) return busy(res, t)
        if (res.status === 401) {
          access = null
          return busy(res, t)
        }
        return { _tag: "refused", reason: `it answered ${res.status}${code ? ` ${code}` : ""}` } satisfies Outcome
      })

      let apple: { readonly token: string; readonly until: number } | null = null
      const appleLock = Semaphore.makeUnsafe(1)
      const appleToken = Effect.fnUntraced(function* (apns: NonNullable<PushKeys["apns"]>) {
        const t = yield* now
        if (apple !== null && apple.until > t) return apple.token
        const token = yield* Effect.promise(() =>
          signJwt(apns.key, { iss: apns.teamId, iat: Math.floor(t / 1000) }, apns.keyId),
        )
        apple = { token, until: t + APPLE_TOKEN_MS }
        return token
      }, appleLock.withPermits(1))

      const sendApple = Effect.fnUntraced(function* (
        apns: NonNullable<PushKeys["apns"]>,
        address: string,
        message: PhoneMessage,
      ) {
        const t = yield* now
        const token = yield* appleToken(apns)
        // Hashed: Apple takes 64 bytes, and has no need to know which chat it is.
        const thread = sha256(message.tag).slice(0, 32)
        const res = yield* http.postApple({
          origin: apns.origin,
          path: `/3/device/${address}`,
          headers: {
            authorization: `bearer ${token}`,
            "apns-topic": apns.topic,
            "apns-push-type": "alert",
            "apns-priority": "10",
            "apns-expiration": String(Math.floor(t / 1000) + TTL_SECONDS),
            "apns-collapse-id": thread,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            ...message.data,
            aps: { alert: { title: message.title, body: message.body }, sound: "default", "thread-id": thread },
          }),
        })
        if (res.status === 200) return { _tag: "sent" } satisfies Outcome
        const error = yield* Schema.decodeUnknownEffect(AppleError)(res.body).pipe(Effect.option)
        const reason = error._tag === "Some" ? error.value.reason : null
        // A token of the other environment (Xcode or the store) is a bad one too.
        if (res.status === 410 || reason === "BadDeviceToken" || reason === "DeviceTokenNotForTopic")
          return { _tag: "gone" } satisfies Outcome
        if (reason === "ExpiredProviderToken") {
          apple = null
          return busy(res, t)
        }
        if (isBusy(res.status)) return busy(res, t)
        return { _tag: "refused", reason: `it answered ${res.status}${reason ? ` ${reason}` : ""}` } satisfies Outcome
      })

      /** Asks the relay to say that a message came. The address is all it is told. */
      const askRelay = Effect.fnUntraced(function* (relay: string, address: string) {
        const t = yield* now
        const res = yield* post(`${relay}${RELAY_PATH}/send`, {
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ address }),
        })
        if (res.status >= 200 && res.status < 300) return { _tag: "sent" } satisfies Outcome
        // Not 404: that is a server that isn't a relay (any more), and says nothing about the phone.
        if (res.status === 410) return { _tag: "gone" } satisfies Outcome
        if (isBusy(res.status)) return busy(res, t)
        return { _tag: "refused", reason: `the relay answered ${res.status}` } satisfies Outcome
      })

      const noKeys: Outcome = { _tag: "refused", reason: "this server has no keys for it" }
      const sendPhone = (kind: string, address: string, message: PhoneMessage): Effect.Effect<Outcome, PushHttpError> =>
        kind === "android" && keys.fcm !== null
          ? sendAndroid(keys.fcm, address, message)
          : kind === "ios" && keys.apns !== null
            ? sendApple(keys.apns, address, message)
            : Effect.succeed(noKeys)

      const unreachable = (e: PushHttpError): Effect.Effect<Outcome> =>
        Effect.succeed(
          e.retry ? { _tag: "retry", reason: e.reason, afterMs: 0 } : { _tag: "refused", reason: e.reason },
        )

      return PushSender.of({
        send: Effect.fn("PushSender.send")(function* (device: DeviceAddress, notice: PushNotice) {
          const sending: Effect.Effect<Outcome, PushHttpError> =
            device.kind === "web" && keys.web !== null
              ? sendWeb(keys.web, device, notice)
              : device.kind === "relay" && keys.relay !== null
                ? askRelay(keys.relay, device.address)
                : sendPhone(device.kind, device.address, yield* phoneMessage(device, notice))
          return yield* sending.pipe(Effect.catch(unreachable))
        }),
        sendRelayed: Effect.fn("PushSender.sendRelayed")(function* (phone: RelayedPhone) {
          const message = { ...relayWords(phone.language), tag: "relay", data: {} }
          return yield* sendPhone(phone.kind, phone.address, message).pipe(Effect.catch(unreachable))
        }),
      })
    }),
  )
}
